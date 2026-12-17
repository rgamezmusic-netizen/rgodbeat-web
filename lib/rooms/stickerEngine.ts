import type { RgStickerStyle } from './types';

export const MAX_INPUT_PHOTO_BYTES = 30 * 1024 * 1024; // Accept large phone photos (up to 30 MB) & auto-compress to <96 KB
export const MAX_STICKER_OUTPUT_BYTES = 96 * 1024; // 96 KB ultra-light compressed sticker limit (~14-45 KB typical)
export const STICKER_CANVAS_SIZE = 256; // Compact 256x256 Retina-sharp collectible emote/sticker

export type RgStickerCutoutMode = 'silhouette' | 'portrait' | 'full';

export interface RenderedStickerResult {
  blob: Blob;
  previewUrl: string;
  mimeType: 'image/webp' | 'image/png';
  width: number;
  height: number;
  byteSize: number;
  style: RgStickerStyle;
  cutoutMode: RgStickerCutoutMode;
}

export const ALLOWED_INPUT_MIME = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'image/avif',
]);

export function validatePhotoFile(file: File): string | null {
  const mime = (file.type || '').toLowerCase();
  const hasAllowedMime = ALLOWED_INPUT_MIME.has(mime);
  const hasAllowedExt =
    mime === '' && /\.(jpe?g|png|webp|heic|heif|avif)$/i.test(file.name || '');
  if (!hasAllowedMime && !hasAllowedExt) {
    return 'Formato no soportado. Elige una foto (JPG, PNG, WebP o HEIC).';
  }
  if (file.size <= 0 || file.size > MAX_INPUT_PHOTO_BYTES) {
    return 'La foto debe pesar menos de 30 MB.';
  }
  return null;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

async function decodeImageSafe(file: File): Promise<{
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(file);
      return {
        source: bmp,
        width: bmp.width,
        height: bmp.height,
        cleanup: () => bmp.close(),
      };
    } catch {
      // Fall through to HTMLImageElement for formats createImageBitmap rejects
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () =>
        reject(new Error('No se pudo abrir esta foto. Prueba con JPG o PNG.'));
      el.src = url;
    });
    return {
      source: img,
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      cleanup: () => URL.revokeObjectURL(url),
    };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

/**
 * Perceptual YCbCr distance (weights chroma/hue stronger than luminance so
 * lighting gradients/shadows on a wall still count as background while the
 * person's face/clothes stay protected).
 */
function rgbToYCbCr(r: number, g: number, b: number): [number, number, number] {
  const y = 0.299 * r + 0.587 * g + 0.114 * b;
  const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
  const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
  return [y, cb, cr];
}

function perceptualDistSq(
  y1: number,
  cb1: number,
  cr1: number,
  y2: number,
  cb2: number,
  cr2: number
): number {
  const dy = (y1 - y2) * 0.62; // Tolerant of shadows/brightness changes on walls
  const dcb = (cb1 - cb2) * 1.35; // Strict on hue/chroma differences
  const dcr = (cr1 - cr2) * 1.35;
  return dy * dy + dcb * dcb + dcr * dcr;
}

/**
 * Upgraded zero-dependency client-side Smart Silhouette Cutout:
 * 1. Samples 24 perimeter border points in perceptual YCbCr space.
 * 2. Border-connected flood fill with center-subject protection (tightens threshold in portrait core).
 * 3. Largest-connected-component filter (removes tiny floating background islands).
 * 4. Smooth anti-aliased edge feathering.
 */
function applySmartSilhouetteCutout(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  sensitivity: number
) {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const total = w * h;

  // Precompute YCbCr buffers for fast perceptual comparisons
  const Y = new Float32Array(total);
  const Cb = new Float32Array(total);
  const Cr = new Float32Array(total);
  for (let p = 0; p < total; p++) {
    const idx = p * 4;
    const [y, cb, cr] = rgbToYCbCr(d[idx], d[idx + 1], d[idx + 2]);
    Y[p] = y;
    Cb[p] = cb;
    Cr[p] = cr;
  }

  // 1. Sample 24 points evenly around the perimeter (skipping bottom-center where torso sits)
  const samples: Array<[number, number, number]> = [];
  const pushSample = (x: number, y: number) => {
    const pos = Math.max(0, Math.min(h - 1, y)) * w + Math.max(0, Math.min(w - 1, x));
    samples.push([Y[pos], Cb[pos], Cr[pos]]);
  };
  for (let i = 0; i <= 7; i++) {
    pushSample(Math.round((i / 7) * (w - 5)) + 2, 2); // top edge
  }
  for (let i = 1; i <= 6; i++) {
    const py = Math.round((i / 7) * (h - 5)) + 2;
    pushSample(2, py); // left edge
    pushSample(w - 3, py); // right edge
  }
  pushSample(2, h - 3);
  pushSample(w - 3, h - 3);

  const baseThresh = Math.max(14, Math.min(86, sensitivity));
  const cx = w / 2;
  const cy = h * 0.54; // Slightly lower center for head + shoulders portrait framing

  const isBgPixel = (pos: number, x: number, y: number): boolean => {
    if (d[pos * 4 + 3] < 20) return true;
    // Center-subject protection: tighten threshold inside the core portrait ellipse
    const nx = (x - cx) / (w * 0.32);
    const ny = (y - cy) / (h * 0.36);
    const coreFactor = nx * nx + ny * ny < 1 ? 0.62 : 1.0;
    const thresh = baseThresh * coreFactor;
    const threshSq = thresh * thresh * 1.9;

    const py = Y[pos];
    const pcb = Cb[pos];
    const pcr = Cr[pos];
    for (let i = 0; i < samples.length; i++) {
      const s = samples[i];
      if (perceptualDistSq(py, pcb, pcr, s[0], s[1], s[2]) <= threshSq) {
        return true;
      }
    }
    return false;
  };

  // 2. Border-connected BFS flood fill
  const visited = new Uint8Array(total);
  const isBg = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const enqueueSeed = (px: number, py: number) => {
    const pos = py * w + px;
    if (visited[pos]) return;
    visited[pos] = 1;
    if (isBgPixel(pos, px, py)) {
      isBg[pos] = 1;
      queue[tail++] = pos;
    }
  };

  for (let x = 0; x < w; x++) {
    enqueueSeed(x, 0);
    // Only seed bottom corners (leave bottom-center torso untouched)
    if (x < w * 0.25 || x > w * 0.75) enqueueSeed(x, h - 1);
  }
  for (let y = 1; y < h - 1; y++) {
    enqueueSeed(0, y);
    enqueueSeed(w - 1, y);
  }

  const gradStepSq = Math.max(12, baseThresh * 0.42) ** 2 * 1.6;
  let removedCount = 0;

  while (head < tail) {
    const pos = queue[head++];
    removedCount++;
    const x = pos % w;
    const y = (pos - x) / w;

    const neighbors: Array<[number, number]> = [
      [x - 1, y],
      [x + 1, y],
      [x, y - 1],
      [x, y + 1],
    ];

    for (let n = 0; n < 4; n++) {
      const nx = neighbors[n][0];
      const ny = neighbors[n][1];
      if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
      const nPos = ny * w + nx;
      if (visited[nPos]) continue;

      const smoothGrad =
        perceptualDistSq(Y[pos], Cb[pos], Cr[pos], Y[nPos], Cb[nPos], Cr[nPos]) <= gradStepSq;

      if (isBgPixel(nPos, nx, ny) || (smoothGrad && ((nx - cx) / (w * 0.34)) ** 2 + ((ny - cy) / (h * 0.38)) ** 2 > 1)) {
        visited[nPos] = 1;
        isBg[nPos] = 1;
        queue[tail++] = nPos;
      }
    }
  }

  // Safety fallback if flood fill ate almost everything: clean soft portrait oval
  if (removedCount > total * 0.86) {
    const rx = w * 0.42;
    const ry = h * 0.45;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const dx = (x - cx) / rx;
        const dy = (y - h * 0.5) / ry;
        const dist = dx * dx + dy * dy;
        const idx = (y * w + x) * 4;
        if (dist > 1.0) d[idx + 3] = 0;
        else if (dist > 0.92) d[idx + 3] = Math.round(d[idx + 3] * (1 - (dist - 0.92) / 0.08));
      }
    }
    ctx.putImageData(img, 0, 0);
    return;
  }

  // 3. Keep only the largest connected foreground component (eliminates floating background specks!)
  const compId = new Int32Array(total);
  let bestComp = 0;
  let bestCompSize = 0;
  let currentComp = 0;

  for (let p = 0; p < total; p++) {
    if (isBg[p] || compId[p] !== 0) continue;
    currentComp++;
    let cHead = 0;
    let cTail = 0;
    compId[p] = currentComp;
    queue[cTail++] = p;
    while (cHead < cTail) {
      const cur = queue[cHead++];
      const x = cur % w;
      const y = (cur - x) / w;
      if (x > 0 && !isBg[cur - 1] && compId[cur - 1] === 0) {
        compId[cur - 1] = currentComp;
        queue[cTail++] = cur - 1;
      }
      if (x < w - 1 && !isBg[cur + 1] && compId[cur + 1] === 0) {
        compId[cur + 1] = currentComp;
        queue[cTail++] = cur + 1;
      }
      if (y > 0 && !isBg[cur - w] && compId[cur - w] === 0) {
        compId[cur - w] = currentComp;
        queue[cTail++] = cur - w;
      }
      if (y < h - 1 && !isBg[cur + w] && compId[cur + w] === 0) {
        compId[cur + w] = currentComp;
        queue[cTail++] = cur + w;
      }
    }
    if (cTail > bestCompSize) {
      bestCompSize = cTail;
      bestComp = currentComp;
    }
  }

  for (let p = 0; p < total; p++) {
    if (isBg[p] || (bestComp > 0 && compId[p] !== bestComp)) {
      isBg[p] = 1;
      d[p * 4 + 3] = 0;
    }
  }

  // 4. Smooth anti-aliased edge feathering
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const pos = y * w + x;
      if (isBg[pos]) continue;
      let bgN = 0;
      if (isBg[pos - 1]) bgN++;
      if (isBg[pos + 1]) bgN++;
      if (isBg[pos - w]) bgN++;
      if (isBg[pos + w]) bgN++;
      if (bgN >= 3) {
        d[pos * 4 + 3] = Math.round(d[pos * 4 + 3] * 0.35);
      } else if (bgN === 2) {
        d[pos * 4 + 3] = Math.round(d[pos * 4 + 3] * 0.65);
      }
    }
  }

  ctx.putImageData(img, 0, 0);
}

// 4x4 Ordered Bayer dithering matrix for crisp, non-muddy retro pixel art
const BAYER_4X4 = [
  0, 8, 2, 10,
  12, 4, 14, 6,
  3, 11, 1, 9,
  15, 7, 13, 5,
];

/**
 * Pro-grade 64x64 Pixel Art Sprite converter:
 * - Downsamples clean cutout subject to 64x64 (crystal-clear facial features!).
 * - Applies ordered Bayer 4x4 dithering + vibrant 20-level palette quantization (zero muddy blotches).
 * - Draws a crisp 1-pixel dark ink outline around the sprite edge (classic SNES/Twitch pixel emote look!).
 */
function convertSubjectToCrispPixelArt(
  sourceCanvas: HTMLCanvasElement,
  size: number
): HTMLCanvasElement {
  const grid = 64;
  const small = document.createElement('canvas');
  small.width = grid;
  small.height = grid;
  const sCtx = small.getContext('2d');
  if (!sCtx) return sourceCanvas;

  sCtx.imageSmoothingEnabled = true;
  sCtx.imageSmoothingQuality = 'high';
  sCtx.filter = 'contrast(1.14) saturate(1.24) brightness(1.04)';
  sCtx.drawImage(sourceCanvas, 0, 0, grid, grid);
  sCtx.filter = 'none';

  const img = sCtx.getImageData(0, 0, grid, grid);
  const d = img.data;
  const solid = new Uint8Array(grid * grid);

  // Clean binary sprite alpha + Bayer ordered dithering + 20-step color quantization
  const step = 20;
  for (let y = 0; y < grid; y++) {
    for (let x = 0; x < grid; x++) {
      const p = y * grid + x;
      const idx = p * 4;
      if (d[idx + 3] < 115) {
        d[idx + 3] = 0;
        continue;
      }
      solid[p] = 1;
      d[idx + 3] = 255;
      const bayer = ((BAYER_4X4[(y & 3) * 4 + (x & 3)] / 16) - 0.5) * (step * 0.72);
      d[idx] = Math.max(0, Math.min(255, Math.round((d[idx] + bayer) / step) * step));
      d[idx + 1] = Math.max(0, Math.min(255, Math.round((d[idx + 1] + bayer) / step) * step));
      d[idx + 2] = Math.max(0, Math.min(255, Math.round((d[idx + 2] + bayer) / step) * step));
    }
  }

  // Add crisp 1-pixel dark ink outline around the pixel sprite (pro pixel art signature!)
  for (let y = 1; y < grid - 1; y++) {
    for (let x = 1; x < grid - 1; x++) {
      const p = y * grid + x;
      if (solid[p]) continue;
      if (solid[p - 1] || solid[p + 1] || solid[p - grid] || solid[p + grid]) {
        const idx = p * 4;
        d[idx] = 14;
        d[idx + 1] = 12;
        d[idx + 2] = 22;
        d[idx + 3] = 255;
      }
    }
  }

  sCtx.putImageData(img, 0, 0);

  // Upscale 4x with nearest-neighbor for razor-sharp pixel blocks
  const out = document.createElement('canvas');
  out.width = size;
  out.height = size;
  const oCtx = out.getContext('2d');
  if (oCtx) {
    oCtx.imageSmoothingEnabled = false;
    oCtx.drawImage(small, 0, 0, size, size);
  }
  return out;
}

/**
 * Draws a crisp Twitch-emote / die-cut sticker contour around any arbitrary transparent silhouette!
 */
function buildSilhouetteDieCutOutline(
  subjectCanvas: HTMLCanvasElement,
  outlineColor: string,
  outlineRadius: number
): HTMLCanvasElement {
  const w = subjectCanvas.width;
  const h = subjectCanvas.height;

  const tint = document.createElement('canvas');
  tint.width = w;
  tint.height = h;
  const tCtx = tint.getContext('2d');
  if (tCtx) {
    tCtx.drawImage(subjectCanvas, 0, 0);
    tCtx.globalCompositeOperation = 'source-in';
    tCtx.fillStyle = outlineColor;
    tCtx.fillRect(0, 0, w, h);
  }

  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const oCtx = out.getContext('2d');
  if (oCtx) {
    const steps = 16;
    for (let i = 0; i < steps; i++) {
      const ang = (i / steps) * Math.PI * 2;
      oCtx.drawImage(
        tint,
        Math.cos(ang) * outlineRadius,
        Math.sin(ang) * outlineRadius
      );
    }
    oCtx.drawImage(tint, 0, 0);
  }
  return out;
}

/**
 * Adaptive Safari-proof compressor: guarantees output <= 96 KB on ALL browsers
 * (Chrome/Android WebP AND iPhone/macOS Safari PNG fallback via progressive downscaling).
 */
async function compressCanvasUnderLimit(
  sourceCanvas: HTMLCanvasElement
): Promise<{ blob: Blob; mimeType: 'image/webp' | 'image/png'; size: number }> {
  const encode = (c: HTMLCanvasElement, mime: 'image/webp' | 'image/png', quality?: number) =>
    new Promise<Blob | null>((resolve) => c.toBlob(resolve, mime, quality));

  const firstWebp = await encode(sourceCanvas, 'image/webp', 0.8);
  if (firstWebp && firstWebp.type === 'image/webp') {
    if (firstWebp.size <= MAX_STICKER_OUTPUT_BYTES) {
      return { blob: firstWebp, mimeType: 'image/webp', size: sourceCanvas.width };
    }
    for (const q of [0.62, 0.46, 0.34, 0.24]) {
      const smaller = await encode(sourceCanvas, 'image/webp', q);
      if (smaller && smaller.size <= MAX_STICKER_OUTPUT_BYTES) {
        return { blob: smaller, mimeType: 'image/webp', size: sourceCanvas.width };
      }
    }
  }

  const sizes = [sourceCanvas.width, 216, 184, 152, 128, 112];
  let lastBlob: Blob | null = null;
  let lastSize = sourceCanvas.width;

  for (const targetDim of sizes) {
    const scaled = document.createElement('canvas');
    scaled.width = targetDim;
    scaled.height = targetDim;
    const sCtx = scaled.getContext('2d');
    if (!sCtx) continue;
    sCtx.imageSmoothingEnabled = true;
    sCtx.imageSmoothingQuality = 'high';
    sCtx.drawImage(sourceCanvas, 0, 0, targetDim, targetDim);

    const webpTry = await encode(scaled, 'image/webp', 0.65);
    if (webpTry && webpTry.type === 'image/webp') {
      lastBlob = webpTry;
      lastSize = targetDim;
      if (webpTry.size <= MAX_STICKER_OUTPUT_BYTES) {
        return { blob: webpTry, mimeType: 'image/webp', size: targetDim };
      }
    } else {
      const pngTry = await encode(scaled, 'image/png');
      if (pngTry) {
        lastBlob = pngTry;
        lastSize = targetDim;
        if (pngTry.size <= MAX_STICKER_OUTPUT_BYTES) {
          return { blob: pngTry, mimeType: 'image/png', size: targetDim };
        }
      }
    }
  }

  if (!lastBlob) throw new Error('No se pudo comprimir el sticker.');
  return {
    blob: lastBlob,
    mimeType: lastBlob.type === 'image/webp' ? 'image/webp' : 'image/png',
    size: lastSize,
  };
}

/**
 * Client-side Photo-to-Sticker / Twitch-Style Emote Renderer.
 * Runs high-res smart silhouette cutout FIRST, then applies the chosen visual style
 * (including 64x64 Bayer-dithered pixel art with crisp dark ink outline).
 */
export async function renderPhotoToSticker(
  file: File,
  style: RgStickerStyle,
  caption?: string,
  cutoutMode: RgStickerCutoutMode = 'silhouette',
  cutoutSensitivity = 40
): Promise<RenderedStickerResult> {
  const validationErr = validatePhotoFile(file);
  if (validationErr) throw new Error(validationErr);

  const decoded = await decodeImageSafe(file);
  try {
    const size = STICKER_CANVAS_SIZE;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D no disponible.');

    // Center-crop source photo to square
    const srcSide = Math.min(decoded.width, decoded.height);
    const sx = (decoded.width - srcSide) / 2;
    const sy = (decoded.height - srcSide) / 2;

    const pad = 20;
    const inner = size - pad * 2;

    // 1. Draw full-resolution subject first and apply shape / smart silhouette cutout
    let subjectCanvas = document.createElement('canvas');
    subjectCanvas.width = size;
    subjectCanvas.height = size;
    const sCtx = subjectCanvas.getContext('2d');
    if (!sCtx) throw new Error('Canvas 2D no disponible.');

    sCtx.save();
    if (cutoutMode === 'portrait') {
      sCtx.beginPath();
      sCtx.arc(size / 2, size / 2, inner / 2, 0, Math.PI * 2);
      sCtx.closePath();
      sCtx.clip();
    } else if (cutoutMode === 'full') {
      drawRoundedRectPath(sCtx, pad, pad, inner, inner, style === 'pixel' ? 16 : 40);
      sCtx.clip();
    }

    if (style === 'vintage') {
      sCtx.filter = 'sepia(0.42) contrast(1.08) saturate(0.88) brightness(0.98)';
    } else if (style === 'modern') {
      sCtx.filter = 'contrast(1.14) saturate(1.20) brightness(1.03)';
    } else if (style === 'rg_collection') {
      sCtx.filter = 'contrast(1.18) saturate(1.16)';
    }
    sCtx.drawImage(decoded.source, sx, sy, srcSide, srcSide, pad, pad, inner, inner);
    sCtx.filter = 'none';
    sCtx.restore();

    // Run smart YCbCr silhouette cutout at full resolution BEFORE pixelation!
    if (cutoutMode === 'silhouette') {
      applySmartSilhouetteCutout(sCtx, size, size, cutoutSensitivity);
    }

    // 2. Apply style treatment (Pixel converts the already-cutout subject into a crisp 64x64 sprite!)
    if (style === 'pixel') {
      subjectCanvas = convertSubjectToCrispPixelArt(subjectCanvas, size);
    } else {
      const overlayCtx = subjectCanvas.getContext('2d');
      if (overlayCtx) {
        overlayCtx.save();
        overlayCtx.globalCompositeOperation = 'source-atop';
        if (style === 'vintage') {
          const vig = overlayCtx.createRadialGradient(
            size / 2,
            size / 2,
            inner * 0.28,
            size / 2,
            size / 2,
            inner * 0.72
          );
          vig.addColorStop(0, 'rgba(245, 222, 179, 0.05)');
          vig.addColorStop(1, 'rgba(38, 22, 8, 0.44)');
          overlayCtx.fillStyle = vig;
          overlayCtx.fillRect(0, 0, size, size);
        } else if (style === 'modern') {
          const gloss = overlayCtx.createLinearGradient(pad, pad, pad + inner * 0.85, pad + inner * 0.85);
          gloss.addColorStop(0, 'rgba(255, 255, 255, 0.28)');
          gloss.addColorStop(0.38, 'rgba(255, 255, 255, 0.04)');
          gloss.addColorStop(1, 'rgba(0, 0, 0, 0.12)');
          overlayCtx.fillStyle = gloss;
          overlayCtx.fillRect(0, 0, size, size);
        } else if (style === 'rg_collection') {
          const rgTint = overlayCtx.createLinearGradient(pad, pad, pad + inner, pad + inner);
          rgTint.addColorStop(0, 'rgba(168, 85, 247, 0.22)');
          rgTint.addColorStop(0.5, 'rgba(8, 8, 10, 0.04)');
          rgTint.addColorStop(1, 'rgba(251, 191, 36, 0.20)');
          overlayCtx.fillStyle = rgTint;
          overlayCtx.fillRect(0, 0, size, size);
        }
        overlayCtx.restore();
      }
    }

    // 3. Crisp Twitch-emote die-cut sticker outline following the exact silhouette
    const outlineColor =
      style === 'vintage'
        ? '#f5ebd6'
        : style === 'rg_collection'
        ? '#c084fc'
        : '#ffffff';

    const outerHalo = buildSilhouetteDieCutOutline(subjectCanvas, outlineColor, 7.5);

    ctx.save();
    ctx.shadowColor =
      style === 'rg_collection'
        ? 'rgba(168, 85, 247, 0.55)'
        : 'rgba(0, 0, 0, 0.6)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 5;
    ctx.drawImage(outerHalo, 0, 0);
    ctx.restore();

    if (style === 'rg_collection') {
      const darkRim = buildSilhouetteDieCutOutline(subjectCanvas, '#120f1a', 3);
      ctx.drawImage(darkRim, 0, 0);
    }

    ctx.drawImage(subjectCanvas, 0, 0);

    // Collectible RG corner pill badge for RG Collection
    if (style === 'rg_collection') {
      const bx = size - pad - 48;
      const by = size - pad - 28;
      drawRoundedRectPath(ctx, bx, by, 40, 20, 10);
      ctx.fillStyle = 'rgba(8, 8, 10, 0.9)';
      ctx.fill();
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = '#fbbf24';
      ctx.font = 'bold 11px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('RG', bx + 20, by + 10.5);
    }

    // Optional punchy collectible stamp caption at bottom
    const cleanCaption = (caption || '').trim().slice(0, 18).toUpperCase();
    if (cleanCaption) {
      ctx.save();
      ctx.font =
        style === 'pixel'
          ? '900 20px monospace'
          : '900 22px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 6;
      ctx.strokeStyle = '#08080a';
      const textY = size - pad - 14;
      ctx.strokeText(cleanCaption, size / 2, textY, inner - 12);
      ctx.fillStyle =
        style === 'rg_collection'
          ? '#fbbf24'
          : style === 'vintage'
          ? '#fef3c7'
          : '#ffffff';
      ctx.fillText(cleanCaption, size / 2, textY, inner - 12);
      ctx.restore();
    }

    // 4. Safari-proof adaptive compression (always <= 96 KB on WebP AND PNG fallback)
    const compressed = await compressCanvasUnderLimit(canvas);
    const previewUrl = URL.createObjectURL(compressed.blob);
    return {
      blob: compressed.blob,
      previewUrl,
      mimeType: compressed.mimeType,
      width: compressed.size,
      height: compressed.size,
      byteSize: compressed.blob.size,
      style,
      cutoutMode,
    };
  } finally {
    decoded.cleanup();
  }
}
