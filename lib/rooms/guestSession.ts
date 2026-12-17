import 'server-only';
import crypto from 'crypto';
import { cookies } from 'next/headers';

export const GUEST_COOKIE_NAME = 'rg_rooms_guest';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface RoomGuestIdentity {
  guestId: string;
  artistName: string;
  avatarUrl?: string | null;
}

function getSigningSecret(): string {
  return (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    'rgodbeat-rooms-guest-fallback'
  );
}

function signPayload(payloadB64: string): string {
  return crypto
    .createHmac('sha256', getSigningSecret())
    .update(payloadB64)
    .digest('base64url');
}

export function encodeGuestCookie(identity: RoomGuestIdentity): string {
  const payloadB64 = Buffer.from(JSON.stringify(identity), 'utf8').toString('base64url');
  const sig = signPayload(payloadB64);
  return `${payloadB64}.${sig}`;
}

export function decodeGuestCookie(raw: string | undefined): RoomGuestIdentity | null {
  if (!raw || !raw.includes('.')) return null;
  const [payloadB64, sig] = raw.split('.');
  if (!payloadB64 || !sig) return null;

  const expected = signPayload(payloadB64);
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      guestId?: string;
      artistName?: string;
      avatarUrl?: string | null;
    };
    if (!parsed.guestId || !UUID_RE.test(parsed.guestId)) return null;
    const cleanName = sanitizeGuestName(parsed.artistName);
    if (!cleanName) return null;
    const safeAvatar =
      typeof parsed.avatarUrl === 'string' && parsed.avatarUrl.startsWith('badge:')
        ? parsed.avatarUrl.slice(0, 32)
        : null;
    return { guestId: parsed.guestId, artistName: cleanName, avatarUrl: safeAvatar };
  } catch {
    return null;
  }
}

export function sanitizeGuestName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 32);
}

export async function readGuestSession(): Promise<RoomGuestIdentity | null> {
  const store = await cookies();
  return decodeGuestCookie(store.get(GUEST_COOKIE_NAME)?.value);
}

export async function createOrUpdateGuestSession(
  artistName: string,
  avatarUrl?: string | null
): Promise<RoomGuestIdentity> {
  const existing = await readGuestSession();
  const cleanName = sanitizeGuestName(artistName) || existing?.artistName || 'Invitado';
  const nextAvatar =
    typeof avatarUrl === 'string' && avatarUrl.startsWith('badge:')
      ? avatarUrl.slice(0, 32)
      : existing?.avatarUrl || null;
  const identity: RoomGuestIdentity = {
    guestId: existing?.guestId || crypto.randomUUID(),
    artistName: cleanName,
    avatarUrl: nextAvatar,
  };
  return identity;
}

export function buildGuestCookieOptions() {
  return {
    name: GUEST_COOKIE_NAME,
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 60 * 60 * 48, // 48 hours matching room TTL
  };
}
