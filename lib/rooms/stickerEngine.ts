import type { RgStickerStyle } from './types';

export const MAX_INPUT_PHOTO_BYTES = 30 * 1024 * 1024; // Accept large phone photos (up to 30 MB) & auto-compress to <96 KB
export const MAX_STICKER_OUTPUT_BYTES = 96 * 1024; // 96 KB ultra-light compressed sticker limit (~12-25 KB typical)
export const STICKER_CANVAS_SIZE = 256; // Compact 256x256 Retina-sharp collectible sticker
export const ALLOWED_INPUT_MIME = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

export interface RenderedStickerResult {
  blob: Blob;
  previewUrl: string;
  mimeType: 'image/webp' | 'image/png';
  width: number;
  height: number;
  byteSize: number;
  style: RgStickerStyle;
}

export function validatePhotoFile(file: File): string | null {
  if (!ALLOWED_INPUT_MIME.has(file.type.toLowerCase())) {
    return 'Formato no soportado. Usa JPG, PNG o WebP.';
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
    const bmp = await createImageBitmap(file);
    return {
      source: bmp,
      width: bmp.width,
      height: bmp.height,
      cleanup: () => bmp.close(),
    };
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('No se pudo decodificar la imagen.'));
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
 * Client-side Photo-to-Sticker Renderer (zero server compute, zero uncompressed uploads).
 * Transforms any user photo into a compact 320x320 collectible die-cut RG Sticker
 * with style-specific visual treatment, outline, drop shadow, and WebP compression.
 */
export async function renderPhotoToSticker(
  file: File,
  style: RgStickerStyle,
  caption?: string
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

    const pad = 22;
    const inner = size - pad * 2;
    const borderRadius = style === 'pixel' ? 18 : 42;

    // 1. Die-cut sticker outer shadow & outline
    ctx.save();
    ctx.shadowColor =
      style === 'rg_collection'
        ? 'rgba(168, 85, 247, 0.55)'
        : 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = 16;
    ctx.shadowOffsetY = 6;
    drawRoundedRectPath(ctx, pad - 8, pad - 8, inner + 16, inner + 16, borderRadius + 6);
    ctx.fillStyle =
      style === 'vintage'
        ? '#f5ebd6'
        : style === 'rg_collection'
        ? '#a855f7'
        : '#ffffff';
    ctx.fill();
    ctx.restore();

    // Inner white crisp die-cut rim for RG Collection
    if (style === 'rg_collection') {
      drawRoundedRectPath(ctx, pad - 4, pad - 4, inner + 8, inner + 8, borderRadius + 3);
      ctx.fillStyle = '#120f1a';
      ctx.fill();
    }

    // 2. Clip inner sticker body and apply selected visual style
    ctx.save();
    drawRoundedRectPath(ctx, pad, pad, inner, inner, borderRadius);
    ctx.clip();

    if (style === 'pixel') {
      // Crisp 16-bit collectible pixel-icon rendering (56x56 grid keeps faces/logos sharp)
      const pixelGrid = 56;
      const tmp = document.createElement('canvas');
      tmp.width = pixelGrid;
      tmp.height = pixelGrid;
      const tCtx = tmp.getContext('2d');
      if (tCtx) {
        tCtx.filter = 'contrast(1.16) saturate(1.22) brightness(1.03)';
        tCtx.drawImage(decoded.source, sx, sy, srcSide, srcSide, 0, 0, pixelGrid, pixelGrid);
        tCtx.filter = 'none';
        // Subtle 16-bit color quantization (preserves facial features & detail)
        const imgData = tCtx.getImageData(0, 0, pixelGrid, pixelGrid);
        const d = imgData.data;
        for (let i = 0; i < d.length; i += 4) {
          d[i] = Math.min(255, Math.round(d[i] / 24) * 24);
          d[i + 1] = Math.min(255, Math.round(d[i + 1] / 24) * 24);
          d[i + 2] = Math.min(255, Math.round(d[i + 2] / 24) * 24);
        }
        tCtx.putImageData(imgData, 0, 0);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(tmp, pad, pad, inner, inner);
        ctx.imageSmoothingEnabled = true;
      }

      // Crisp retro pixel-icon inner border + corner highlight pixels
      const px = 6;
      ctx.strokeStyle = '#09090d';
      ctx.lineWidth = px;
      ctx.strokeRect(pad + px / 2, pad + px / 2, inner - px, inner - px);
      ctx.strokeStyle = 'rgba(192, 132, 252, 0.85)';
      ctx.lineWidth = 3;
      ctx.strokeRect(pad + px + 1.5, pad + px + 1.5, inner - px * 2 - 3, inner - px * 2 - 3);

      // 4 crisp pixel corner studs (game-icon feel)
      ctx.fillStyle = '#fbbf24';
      const inset = pad + px + 4;
      const far = pad + inner - px - 10;
      ctx.fillRect(inset, inset, 6, 6);
      ctx.fillRect(far, inset, 6, 6);
      ctx.fillRect(inset, far, 6, 6);
      ctx.fillRect(far, far, 6, 6);
    } else {
      if (style === 'vintage') {
        ctx.filter = 'sepia(0.42) contrast(1.08) saturate(0.88) brightness(0.98)';
      } else if (style === 'modern') {
        ctx.filter = 'contrast(1.12) saturate(1.18) brightness(1.03)';
      } else if (style === 'rg_collection') {
        ctx.filter = 'contrast(1.16) saturate(1.12)';
      }
      ctx.drawImage(decoded.source, sx, sy, srcSide, srcSide, pad, pad, inner, inner);
      ctx.filter = 'none';
    }

    // Style-specific collectible overlays
    if (style === 'vintage') {
      const vig = ctx.createRadialGradient(size / 2, size / 2, inner * 0.28, size / 2, size / 2, inner * 0.72);
      vig.addColorStop(0, 'rgba(245, 222, 179, 0.05)');
      vig.addColorStop(1, 'rgba(38, 22, 8, 0.48)');
      ctx.fillStyle = vig;
      ctx.fillRect(pad, pad, inner, inner);
    } else if (style === 'modern') {
      // Glossy diagonal collectible highlight sheen
      const gloss = ctx.createLinearGradient(pad, pad, pad + inner * 0.85, pad + inner * 0.85);
      gloss.addColorStop(0, 'rgba(255, 255, 255, 0.30)');
      gloss.addColorStop(0.35, 'rgba(255, 255, 255, 0.06)');
      gloss.addColorStop(0.5, 'rgba(255, 255, 255, 0)');
      gloss.addColorStop(1, 'rgba(0, 0, 0, 0.14)');
      ctx.fillStyle = gloss;
      ctx.fillRect(pad, pad, inner, inner);
    } else if (style === 'rg_collection') {
      // Obsidian-purple rim gradient + gold collectible RG seal
      const rgTint = ctx.createLinearGradient(pad, pad, pad + inner, pad + inner);
      rgTint.addColorStop(0, 'rgba(168, 85, 247, 0.24)');
      rgTint.addColorStop(0.5, 'rgba(8, 8, 10, 0.05)');
      rgTint.addColorStop(1, 'rgba(251, 191, 36, 0.22)');
      ctx.fillStyle = rgTint;
      ctx.fillRect(pad, pad, inner, inner);

      // Subtle inner gold frame
      drawRoundedRectPath(ctx, pad + 3, pad + 3, inner - 6, inner - 6, borderRadius - 3);
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.75)';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      // Collectible "RG" corner pill badge
      const bx = pad + inner - 56;
      const by = pad + inner - 34;
      drawRoundedRectPath(ctx, bx, by, 44, 22, 11);
      ctx.fillStyle = 'rgba(8, 8, 10, 0.86)';
      ctx.fill();
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = '#fbbf24';
      ctx.font = 'bold 12px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('RG', bx + 22, by + 11.5);
    }

    ctx.restore();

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
      const textY = size - pad - 18;
      ctx.strokeText(cleanCaption, size / 2, textY, inner - 14);
      ctx.fillStyle =
        style === 'rg_collection'
          ? '#fbbf24'
          : style === 'vintage'
          ? '#fef3c7'
          : '#ffffff';
      ctx.fillText(cleanCaption, size / 2, textY, inner - 14);
      ctx.restore();
    }

    // 3. Adaptive auto-compression to ultra-light WebP (fallback PNG) within strict 96 KB budget
    const toBlob = (mime: 'image/webp' | 'image/png', quality?: number) =>
      new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, quality));

    let blob = await toBlob('image/webp', 0.74);
    let mimeType: 'image/webp' | 'image/png' = 'image/webp';
    if (!blob || blob.type !== 'image/webp') {
      blob = await toBlob('image/png');
      mimeType = 'image/png';
    } else {
      for (const q of [0.56, 0.42, 0.3]) {
        if (blob.size <= MAX_STICKER_OUTPUT_BYTES) break;
        const smaller = await toBlob('image/webp', q);
        if (smaller) blob = smaller;
      }
    }
    if (!blob) throw new Error('No se pudo comprimir el sticker.');
    if (blob.size > MAX_STICKER_OUTPUT_BYTES) {
      throw new Error('No se pudo reducir el sticker por debajo de 96 KB.');
    }

    const previewUrl = URL.createObjectURL(blob);
    return {
      blob,
      previewUrl,
      mimeType,
      width: size,
      height: size,
      byteSize: blob.size,
      style,
    };
  } finally {
    decoded.cleanup();
  }
}
