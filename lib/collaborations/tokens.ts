import 'server-only';
import { createHash, randomBytes } from 'node:crypto';

export const DEFAULT_INVITE_TTL_DAYS = 14;

/**
 * Generates an unguessable 256-bit URL-safe token and its SHA-256 hex digest.
 * Only `tokenHash` is stored in Postgres; `rawToken` is returned once to the admin / email.
 */
export function generateInviteToken(ttlDays = DEFAULT_INVITE_TTL_DAYS): {
  rawToken: string;
  tokenHash: string;
  expiresAt: string;
} {
  const rawToken = randomBytes(32).toString('base64url');
  const tokenHash = hashInviteToken(rawToken);
  const expiresAt = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000).toISOString();
  return { rawToken, tokenHash, expiresAt };
}

export function hashInviteToken(rawToken: string): string {
  return createHash('sha256').update(rawToken.trim()).digest('hex');
}

export function buildCollaboratorPortalUrl(rawToken: string, origin?: string): string {
  const base = (
    origin ||
    process.env.NEXT_PUBLIC_SITE_URL ||
    'https://www.rgodbeat.com'
  ).replace(/\/+$/, '');
  return `${base}/collaborations/${encodeURIComponent(rawToken)}`;
}
