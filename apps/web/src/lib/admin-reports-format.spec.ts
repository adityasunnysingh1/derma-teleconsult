import { describe, expect, it } from 'vitest';
import { canComplete, canFail, canStart, fmtDate } from './admin-reports-format';

describe('fmtDate', () => {
  it('returns dash for null/undefined/empty', () => {
    expect(fmtDate(null)).toBe('-');
    expect(fmtDate(undefined)).toBe('-');
    expect(fmtDate('')).toBe('-');
  });
  it('passes through unparseable values', () => {
    expect(fmtDate('not-a-date')).toBe('not-a-date');
  });
  it('formats a valid ISO timestamp', () => {
    const out = fmtDate('2026-01-01T00:00:00.000Z');
    expect(out).not.toBe('-');
    expect(typeof out).toBe('string');
    expect(out.length).toBeGreaterThan(0);
  });
});

describe('lifecycle predicates', () => {
  it('start only from PENDING', () => {
    expect(canStart('PENDING')).toBe(true);
    expect(canStart('RUNNING')).toBe(false);
    expect(canStart('COMPLETED')).toBe(false);
    expect(canStart('FAILED')).toBe(false);
  });
  it('complete/fail only from RUNNING', () => {
    expect(canComplete('RUNNING')).toBe(true);
    expect(canComplete('PENDING')).toBe(false);
    expect(canFail('RUNNING')).toBe(true);
    expect(canFail('COMPLETED')).toBe(false);
  });
});
