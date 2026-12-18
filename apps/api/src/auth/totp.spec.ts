import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { base32Decode, base32Encode, totpGenerate, totpVerify } from './totp';

// RFC 6238 Appendix B vectors (SHA1, 8 digits, secret = ASCII "12345678901234567890")
const RFC_SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
const VECTORS: Array<[number, string]> = [
  [59, '94287082'],
  [1111111109, '07081804'],
  [1111111111, '14050471'],
  [1234567890, '89005924'],
  [2000000000, '69279037'],
  [20000000000, '65353130'],
];

describe('TOTP (RFC 6238)', () => {
  it.each(VECTORS)('matches RFC vector at T=%is', (seconds, expected) => {
    expect(totpGenerate(RFC_SECRET, { timeMs: seconds * 1000, digits: 8 })).toBe(expected);
  });

  it('base32 round-trips arbitrary bytes', () => {
    for (let i = 0; i < 20; i++) {
      const buf = randomBytes(20);
      expect(base32Decode(base32Encode(buf)).equals(buf)).toBe(true);
    }
  });

  it('verifies a current 6-digit code and rejects a wrong one', () => {
    const secret = base32Encode(randomBytes(20));
    const code = totpGenerate(secret);
    expect(totpVerify(secret, code)).toBe(true);
    const wrong = code === '000000' ? '111111' : '000000';
    expect(totpVerify(secret, wrong)).toBe(false);
    expect(totpVerify(secret, 'abc123')).toBe(false);
  });

  it('accepts the previous step within the clock-drift window', () => {
    const secret = base32Encode(randomBytes(20));
    const previous = totpGenerate(secret, { timeMs: Date.now() - 30_000 });
    expect(totpVerify(secret, previous, 1)).toBe(true);
    expect(totpVerify(secret, previous, 0)).toBe(false);
  });
});