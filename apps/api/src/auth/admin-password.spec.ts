import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from './admin-password';

describe('scrypt password hashing', () => {
  it('verifies the correct password and rejects wrong ones', () => {
    const stored = hashPassword('Correct-Horse-9');
    expect(verifyPassword('Correct-Horse-9', stored)).toBe(true);
    expect(verifyPassword('Correct-Horse-8', stored)).toBe(false);
  });

  it('produces unique salts per hash', () => {
    expect(hashPassword('same-password-1')).not.toBe(hashPassword('same-password-1'));
  });

  it('rejects malformed stored hashes without throwing', () => {
    expect(verifyPassword('x', 'garbage')).toBe(false);
    expect(verifyPassword('x', 'scrypt$zz$zz')).toBe(false);
    expect(verifyPassword('x', 'bcrypt$aa$bb')).toBe(false);
  });
});