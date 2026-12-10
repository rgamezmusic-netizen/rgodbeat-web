/**
 * Client-side Cover Artwork Optimizer for RGodBeat.
 * Produces a razor-sharp, ultra-lightweight WebP (800x800, ~50-110 KB) for the website
 * while allowing the untouched original high-res artwork to be archived in private storage.
 */

export interface OptimizedCoverResult {
  webFile: File;
  ext: "webp" | "jpg";
  contentType: "image/webp" | "image/jpeg";
  width: number;
  height: number;
  originalBytes: number;
  optimizedBytes: number;
}

const TARGET_MAX_DIMENSION = 800;
const WEBP_QUALITY = 0.82;
const JPEG_QUALITY = 0.84;

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("No se pudo decodificar la imagen de portada."));
    };
    img.src = objectUrl;
  });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  type: "image/webp" | "image/jpeg",
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), type, quality);
  });
}

export async function optimizeCoverForWeb(file: File): Promise<OptimizedCoverResult> {
  const img = await loadImageElement(file);
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;

  // Preserve aspect ratio while capping longest side to 800px (sharp on 2x Retina cards & vinyls)
  const scale = Math.min(1, TARGET_MAX_DIMENSION / Math.max(srcW, srcH));
  const outW = Math.max(1, Math.round(srcW * scale));
  const outH = Math.max(1, Math.round(srcH * scale));

  const canvas = document.createElement("canvas");
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas 2D no disponible para optimizar la carátula.");
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, outW, outH);

  // Prefer WebP; fall back to JPEG if browser cannot encode WebP
  let blob = await canvasToBlob(canvas, "image/webp", WEBP_QUALITY);
  let ext: "webp" | "jpg" = "webp";
  let contentType: "image/webp" | "image/jpeg" = "image/webp";

  if (!blob || blob.type !== "image/webp") {
    blob = await canvasToBlob(canvas, "image/jpeg", JPEG_QUALITY);
    ext = "jpg";
    contentType = "image/jpeg";
  }

  if (!blob) {
    throw new Error("No se pudo comprimir la carátula para web.");
  }

  // If the original file was already a tiny WebP smaller than the re-encoded version, keep it directly
  if (file.type === "image/webp" && file.size <= blob.size && srcW <= TARGET_MAX_DIMENSION && srcH <= TARGET_MAX_DIMENSION) {
    return {
      webFile: file,
      ext: "webp",
      contentType: "image/webp",
      width: srcW,
      height: srcH,
      originalBytes: file.size,
      optimizedBytes: file.size,
    };
  }

  const baseName = file.name.replace(/\.[^.]+$/, "") || "cover";
  const webFile = new File([blob], `${baseName}-web.${ext}`, { type: contentType });

  return {
    webFile,
    ext,
    contentType,
    width: outW,
    height: outH,
    originalBytes: file.size,
    optimizedBytes: webFile.size,
  };
}

export function formatBytesCompact(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
