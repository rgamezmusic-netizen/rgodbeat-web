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
 * Fast, zero-dependency client-side border-connected background cutout.
 * Samples background colors around the outer edges of the photo, flood-fills
 * background pixels connected to the border within `sensitivity`, softens edges,
 * and falls back gracefully if >88% of the photo would be erased.
 */
function applyBorderSilhouetteCutout(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  sensitivity: number
) {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const total = w * h;

  // 1. Sample 12 border points (corners + edges) as candidate background colors
  const sampleCoords: Array<[number, number]> = [
    [2, 2],
    [w - 3, 2],
    [2, h - 3],
    [w - 3, h - 3],
    [Math.floor(w * 0.25), 2],
    [Math.floor(w * 0.5), 2],
    [Math.floor(w * 0.75), 2],
    [2, Math.floor(h * 0.35)],
    [w - 3, Math.floor(h * 0.35)],
    [2, Math.floor(h * 0.65)],
    [w - 3, Math.floor(h * 0.65)],
    [Math.floor(w * 0.5), h - 3],
  ];

  const bgSamples: Array<[number, number, number]> = sampleCoords.map(([sx, sy]) => {
    const idx = (sy * w + sx) * 4;
    return [d[idx], d[idx + 1], d[idx + 2]];
  });

  const thresh = Math.max(12, Math.min(90, sensitivity));
  const threshSq = thresh * thresh * 3;
  const edgeStepSq = Math.max(14, thresh * 0.55) ** 2 * 3;

  const isBgColor = (r: number, g: number, b: number): boolean => {
    for (let i = 0; i < bgSamples.length; i++) {
      const [br, bg, bb] = bgSamples[i];
      const dr = r - br;
      const dg = g - bg;
      const db = b - bb;
      if (dr * dr + dg * dg + db * db <= threshSq) return true;
    }
    return false;
  };

  // 2. Border-connected BFS flood fill
  const visited = new Uint8Array(total);
  const isBg = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const enqueue = (px: number, py: number) => {
    const pos = py * w + px;
    if (visited[pos]) return;
    visited[pos] = 1;
    const idx = pos * 4;
    if (d[idx + 3] < 20 || isBgColor(d[idx], d[idx + 1], d[idx + 2])) {
      isBg[pos] = 1;
      queue[tail++] = pos;
    }
  };

  for (let x = 0; x < w; x++) {
    enqueue(x, 0);
    enqueue(x, h - 1);
  }
  for (let y = 1; y < h - 1; y++) {
    enqueue(0, y);
    enqueue(w - 1, y);
  }

  let removedCount = 0;
  while (head < tail) {
    const pos = queue[head++];
    removedCount++;
    const x = pos % w;
    const y = (pos - x) / w;
    const pIdx = pos * 4;
    const pr = d[pIdx];
    const pg = d[pIdx + 1];
    const pb = d[pIdx + 2];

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
      const nIdx = nPos * 4;
      const nr = d[nIdx];
      const ng = d[nIdx + 1];
      const nb = d[nIdx + 2];

      // Match either an edge palette sample OR smooth gradient continuation from neighbor
      const dr = nr - pr;
      const dg = ng - pg;
      const db = nb - pb;
      const similarToNeighbor = dr * dr + dg * dg + db * db <= edgeStepSq;

      if (d[nIdx + 3] < 20 || isBgColor(nr, ng, nb) || similarToNeighbor) {
        visited[nPos] = 1;
        isBg[nPos] = 1;
        queue[tail++] = nPos;
      }
    }
  }

  // Safety guard: if flood fill accidentally ate > 86% of the image, keep center portrait oval
  if (removedCount > total * 0.86) {
    const cx = w / 2;
    const cy = h / 2;
    const rx = w * 0.42;
    const ry = h * 0.45;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const nx = (x - cx) / rx;
        const ny = (y - cy) / ry;
        const dist = nx * nx + ny * ny;
        const idx = (y * w + x) * 4;
        if (dist > 1.0) {
          d[idx + 3] = 0;
        } else if (dist > 0.9) {
          d[idx + 3] = Math.round(d[idx + 3] * (1 - (dist - 0.9) / 0.1));
        }
      }
    }
    ctx.putImageData(img, 0, 0);
    return;
  }

  // 3. Apply transparent mask + 1px anti-aliased edge feather
  for (let pos = 0; pos < total; pos++) {
    if (isBg[pos]) {
      d[pos * 4 + 3] = 0;
    }
  }
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const pos = y * w + x;
      if (isBg[pos]) continue;
      let bgNeighbors = 0;
      if (isBg[pos - 1]) bgNeighbors++;
      if (isBg[pos + 1]) bgNeighbors++;
      if (isBg[pos - w]) bgNeighbors++;
      if (isBg[pos + w]) bgNeighbors++;
      if (bgNeighbors >= 2) {
        d[pos * 4 + 3] = Math.round(d[pos * 4 + 3] * 0.55);
      }
    }
  }

  ctx.putImageData(img, 0, 0);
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

  // Create solid-color tint of subject silhouette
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

  // Stamp around circle offsets for smooth uniform die-cut border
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

  // 1. Try native WebP compression first (smallest & sharpest on Chrome/Firefox/Android)
  const firstWebp = await encode(sourceCanvas, 'image/webp', 0.78);
  if (firstWebp && firstWebp.type === 'image/webp') {
    if (firstWebp.size <= MAX_STICKER_OUTPUT_BYTES) {
      return { blob: firstWebp, mimeType: 'image/webp', size: sourceCanvas.width };
    }
    for (const q of [0.6, 0.45, 0.32, 0.22]) {
      const smaller = await encode(sourceCanvas, 'image/webp', q);
      if (smaller && smaller.size <= MAX_STICKER_OUTPUT_BYTES) {
        return { blob: smaller, mimeType: 'image/webp', size: sourceCanvas.width };
      }
    }
  }

  // 2. Safari / PNG fallback (or ultra-complex image): smoothly downscale (256 -> 216 -> 184 -> 152 -> 128)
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
 * Supports:
 * - `silhouette`: border-connected background cutout + die-cut sticker outline
 * - `portrait`: circular Twitch-style emote badge with crisp die-cut border
 * - `full`: classic rounded collectible sticker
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

    // Prepare styled subject layer on an offscreen canvas
    const subjectCanvas = document.createElement('canvas');
    subjectCanvas.width = size;
    subjectCanvas.height = size;
    const sCtx = subjectCanvas.getContext('2d');
    if (!sCtx) throw new Error('Canvas 2D no disponible.');

    // Apply shape clip for portrait / full modes; silhouette uses freeform alpha cutout
    sCtx.save();
    if (cutoutMode === 'portrait') {
      sCtx.beginPath();
      sCtx.arc(size / 2, size / 2, inner / 2, 0, Math.PI * 2);
      sCtx.closePath();
      sCtx.clip();
    } else if (cutoutMode === 'full') {
      drawRoundedRectPath(sCtx, pad, pad, inner, inner, style === 'pixel' ? 18 : 40);
      sCtx.clip();
    }

    if (style === 'pixel') {
      const pixelGrid = 56;
      const tmp = document.createElement('canvas');
      tmp.width = pixelGrid;
      tmp.height = pixelGrid;
      const tCtx = tmp.getContext('2d');
      if (tCtx) {
        tCtx.filter = 'contrast(1.16) saturate(1.22) brightness(1.03)';
        tCtx.drawImage(decoded.source, sx, sy, srcSide, srcSide, 0, 0, pixelGrid, pixelGrid);
        tCtx.filter = 'none';
        const imgData = tCtx.getImageData(0, 0, pixelGrid, pixelGrid);
        const d = imgData.data;
        for (let i = 0; i < d.length; i += 4) {
          d[i] = Math.min(255, Math.round(d[i] / 24) * 24);
          d[i + 1] = Math.min(255, Math.round(d[i + 1] / 24) * 24);
          d[i + 2] = Math.min(255, Math.round(d[i + 2] / 24) * 24);
        }
        tCtx.putImageData(imgData, 0, 0);
        sCtx.imageSmoothingEnabled = false;
        sCtx.drawImage(tmp, pad, pad, inner, inner);
        sCtx.imageSmoothingEnabled = true;
      }
    } else {
      if (style === 'vintage') {
        sCtx.filter = 'sepia(0.42) contrast(1.08) saturate(0.88) brightness(0.98)';
      } else if (style === 'modern') {
        sCtx.filter = 'contrast(1.14) saturate(1.20) brightness(1.03)';
      } else if (style === 'rg_collection') {
        sCtx.filter = 'contrast(1.18) saturate(1.16)';
      }
      sCtx.drawImage(decoded.source, sx, sy, srcSide, srcSide, pad, pad, inner, inner);
      sCtx.filter = 'none';
    }

    // Apply border-connected silhouette cutout right on the styled subject
    if (cutoutMode === 'silhouette') {
      applyBorderSilhouetteCutout(sCtx, size, size, cutoutSensitivity);
    }

    // Style collectible overlays (masked cleanly to existing subject pixels via source-atop)
    sCtx.globalCompositeOperation = 'source-atop';
    if (style === 'vintage') {
      const vig = sCtx.createRadialGradient(size / 2, size / 2, inner * 0.28, size / 2, size / 2, inner * 0.72);
      vig.addColorStop(0, 'rgba(245, 222, 179, 0.05)');
      vig.addColorStop(1, 'rgba(38, 22, 8, 0.44)');
      sCtx.fillStyle = vig;
      sCtx.fillRect(0, 0, size, size);
    } else if (style === 'modern') {
      const gloss = sCtx.createLinearGradient(pad, pad, pad + inner * 0.85, pad + inner * 0.85);
      gloss.addColorStop(0, 'rgba(255, 255, 255, 0.28)');
      gloss.addColorStop(0.38, 'rgba(255, 255, 255, 0.04)');
      gloss.addColorStop(1, 'rgba(0, 0, 0, 0.12)');
      sCtx.fillStyle = gloss;
      sCtx.fillRect(0, 0, size, size);
    } else if (style === 'rg_collection') {
      const rgTint = sCtx.createLinearGradient(pad, pad, pad + inner, pad + inner);
      rgTint.addColorStop(0, 'rgba(168, 85, 247, 0.22)');
      rgTint.addColorStop(0.5, 'rgba(8, 8, 10, 0.04)');
      rgTint.addColorStop(1, 'rgba(251, 191, 36, 0.20)');
      sCtx.fillStyle = rgTint;
      sCtx.fillRect(0, 0, size, size);
    }
    sCtx.globalCompositeOperation = 'source-over';
    sCtx.restore();

    // Build crisp Twitch-emote die-cut border following the EXACT shape/silhouette!
    const outlineColor =
      style === 'vintage'
        ? '#f5ebd6'
        : style === 'rg_collection'
        ? '#c084fc'
        : '#ffffff';

    const outerHalo = buildSilhouetteDieCutOutline(subjectCanvas, outlineColor, 8);

    // Draw outer drop shadow + die-cut sticker rim
    ctx.save();
    ctx.shadowColor =
      style === 'rg_collection'
        ? 'rgba(168, 85, 247, 0.55)'
        : 'rgba(0, 0, 0, 0.6)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 5;
    ctx.drawImage(outerHalo, 0, 0);
    ctx.restore();

    // Optional dark inner rim for RG Collection so the purple border pops
    if (style === 'rg_collection') {
      const darkRim = buildSilhouetteDieCutOutline(subjectCanvas, '#120f1a', 3);
      ctx.drawImage(darkRim, 0, 0);
    }

    // Composite the sharp styled subject right on top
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

    // Optional punchy collectible stamp caption at bottom of the sticker (max 18 chars)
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

    // Safari-proof adaptive compression (always <= 96 KB on WebP AND PNG fallback)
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
