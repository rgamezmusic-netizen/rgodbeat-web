/**
 * Lightweight text moderation & rate-limit helpers for RG Rooms.
 * Zero external paid dependencies; enforces clean, safe community chat.
 */

const BLOCKED_TERMS = [
  /\b(kys|kill\s*yourself)\b/i,
  /\b(nigg[ae]r|faggot)\b/i,
  /(?:https?:\/\/|www\.)\S{4,}/i, // Block spam links in ephemeral social rooms
];

export const MAX_MESSAGE_LENGTH = 500;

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
        error: 'Mensaje bloqueado por moderación automática (enlaces externos o lenguaje prohibido).',
      };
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
