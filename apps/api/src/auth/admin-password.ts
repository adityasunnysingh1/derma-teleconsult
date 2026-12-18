import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

// scrypt: memory-hard, no native deps (works on Windows/Alpine without node-gyp).
const KEYLEN = 64;
const PARAMS = { N: 16384, r: 8, p: 1 } as const;

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, KEYLEN, PARAMS);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt' || !parts[1] || !parts[2]) return false;
  const expected = Buffer.from(parts[2], 'hex');
  if (expected.length !== KEYLEN) return false;
  const actual = scryptSync(password, Buffer.from(parts[1], 'hex'), KEYLEN, PARAMS);
  return timingSafeEqual(actual, expected);
}