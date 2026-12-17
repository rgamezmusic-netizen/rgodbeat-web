/**
 * Lightweight text moderation & rate-limit helpers for RG Rooms.
 * Zero external paid dependencies; allows official YouTube links while blocking spam URLs.
 */

const BLOCKED_TERMS = [
  /\b(kys|kill\s*yourself)\b/i,
  /\b(nigg[ae]r|faggot)\b/i,
];

const URL_FINDER_RE = /(?:https?:\/\/|www\.)\S{4,}/gi;
const YOUTUBE_URL_RE =
  /^(?:https?:\/\/)?(?:www\.|m\.|music\.)?(?:youtube\.com\/(?:watch\?[^\s]*v=|shorts\/|embed\/|live\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})(?:[?&/#][^\s]*)?$/i;

export const MAX_MESSAGE_LENGTH = 500;

/** Extracts an 11-char YouTube video ID from any message containing a valid YouTube link. */
export function extractYouTubeVideoId(text: string | null | undefined): string | null {
  if (!text) return null;
  const urls = text.match(URL_FINDER_RE);
  if (!urls) return null;
  for (const raw of urls) {
    const clean = raw.replace(/[),.;!?]+$/, '');
    const m = clean.match(YOUTUBE_URL_RE);
    if (m?.[1]) return m[1];
  }
  return null;
}

export function moderateRoomMessage(raw: unknown): {
  ok: boolean;
  body?: string;
  error?: string;
} {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Mensaje inválido.' };
  }
  const cleaned = raw
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) {
    return { ok: false, error: 'Escribe un mensaje antes de enviar.' };
  }
  if (cleaned.length > MAX_MESSAGE_LENGTH) {
    return { ok: false, error: `El mensaje no puede superar ${MAX_MESSAGE_LENGTH} caracteres.` };
  }

  for (const pattern of BLOCKED_TERMS) {
    if (pattern.test(cleaned)) {
      return {
        ok: false,
        error: 'Mensaje bloqueado por moderación automática.',
      };
    }
  }

  // Allow official YouTube links, block all other external spam/phishing URLs
  const urls = cleaned.match(URL_FINDER_RE);
  if (urls) {
    for (const rawUrl of urls) {
      const cleanUrl = rawUrl.replace(/[),.;!?]+$/, '');
      if (!YOUTUBE_URL_RE.test(cleanUrl)) {
        return {
          ok: false,
          error: 'Solo se permiten enlaces de YouTube en el chat.',
        };
      }
    }
  }

  return { ok: true, body: cleaned };
}

// Simple per-user sliding-window rate limiter (server memory, zero Redis cost)
const buckets = new Map<string, number[]>();

export function checkRoomRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number
): boolean {
  const now = Date.now();
  const recent = (buckets.get(key) || []).filter((ts) => now - ts < windowMs);
  if (recent.length >= maxRequests) {
    buckets.set(key, recent);
    return false;
  }
  recent.push(now);
  buckets.set(key, recent);
  return true;
}
