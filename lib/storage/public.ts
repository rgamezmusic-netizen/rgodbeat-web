/**
 * RGODBEAT 2.0 - Public Storage Helper
 * Manages public assets (beat cover artwork and preview audio) in the 'rgodbeat-public' bucket.
 */

export const PUBLIC_STORAGE_BUCKET = "rgodbeat-public";

/**
 * Expected path formats for public assets:
 * - covers/{beat_id}/cover.{ext}
 * - previews/{beat_id}/preview.mp3
 */
export function getPublicCoverPath(beatId: string, ext: "jpg" | "png" | "webp" = "jpg"): string {
  const cleanId = beatId.trim();
  return `covers/${cleanId}/cover.${ext}`;
}

export function getPublicPreviewPath(beatId: string): string {
  const cleanId = beatId.trim();
  return `previews/${cleanId}/preview.mp3`;
}

/**
 * Validates that a storage path follows the expected public conventions and prevents traversal.
 * Supports both legacy Supabase paths ("covers/...", "previews/...") and Cloudflare R2 paths ("r2:covers/...", "r2:previews/...").
 */
export function validatePublicPath(path: string | null | undefined): boolean {
  if (!path || typeof path !== "string") return false;
  const normalized = path.trim().replace(/\\/g, "/");
  const stripped = normalized.startsWith("r2:") ? normalized.slice(3) : normalized;

  // Prevent directory traversal attacks
  if (stripped.includes("..") || stripped.startsWith("/")) return false;

  return stripped.startsWith("covers/") || stripped.startsWith("previews/");
}

/**
 * Generates a public CDN URL from a stored relative path.
 * - "r2:covers/..." or "r2:previews/..." resolves against Cloudflare R2 public URL (0 egress cost).
 * - Legacy "covers/..." or "previews/..." resolves against Supabase Storage ('rgodbeat-public').
 */
export function getPublicStorageUrl(path: string | null | undefined): string | null {
  if (!path || typeof path !== "string") return null;
  const trimmed = path.trim();

  if (!validatePublicPath(trimmed)) {
    // If not a standard public path, return null to protect architecture
    return null;
  }

  if (trimmed.startsWith("r2:")) {
    const r2Base = (
      process.env.NEXT_PUBLIC_CLOUDFLARE_R2_PUBLIC_URL?.trim() ||
      process.env.CLOUDFLARE_R2_PUBLIC_URL?.trim() ||
      ""
    ).replace(/\/+$/, "");
    if (!r2Base) return null;
    const key = trimmed.slice(3).replace(/^\/+/, "");
    try {
      const base = new URL(r2Base);
      if (base.protocol !== "https:" && base.protocol !== "http:") return null;
      return new URL(`/${key}`, base).toString();
    } catch {
      return null;
    }
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  if (!supabaseUrl) return null;
  const cleanPath = trimmed.replace(/^\/+/, "");

  try {
    const base = new URL(supabaseUrl);
    if (base.protocol !== "https:" && base.protocol !== "http:") return null;
    return new URL(`/storage/v1/object/public/${PUBLIC_STORAGE_BUCKET}/${cleanPath}`, base).toString();
  } catch {
    return null;
  }
}
