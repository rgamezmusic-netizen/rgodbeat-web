import crypto from 'crypto';

/**
 * Hashes an optional room passcode using Node's native scrypt (zero dependencies).
 * Format: `scrypt:<saltHex>:<derivedKeyHex>`
 */
export function hashRoomPasscode(raw: string): string {
  const clean = raw.trim();
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(clean, salt, 32).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

/**
 * Constant-time verification of a user-entered room passcode against stored scrypt hash.
 */
export function verifyRoomPasscode(raw: string, storedHash: string | null | undefined): boolean {
  if (!storedHash || !storedHash.startsWith('scrypt:')) return false;
  const parts = storedHash.split(':');
  if (parts.length !== 3) return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const actual = crypto.scryptSync(raw.trim(), salt, 32);
    const expected = Buffer.from(expectedHex, 'hex');
    if (actual.length !== expected.length) return false;
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}
