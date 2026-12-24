import { describe, expect, it } from 'vitest';
import {
  addIstDaysStr, countdownMs, formatCountdown, formatMoney, istDateStr,
  mapHoldError, mapOrderError, pickBookableMode, upcomingIstDates, weekdayLabel,
} from './booking-format';

describe('IST date helpers (fixed clock)', () => {
  // 2026-01-01T00:30:00Z == 2026-01-01 06:00 IST ; 2025-12-31T20:00:00Z == 2026-01-01 01:30 IST
  it('rolls the calendar date by the +05:30 offset', () => {
    expect(istDateStr(Date.parse('2025-12-31T20:00:00Z'))).toBe('2026-01-01');
    expect(istDateStr(Date.parse('2026-01-01T18:30:00Z'))).toBe('2026-01-02');
  });
  it('adds whole IST days', () => {
    expect(addIstDaysStr('2026-01-01', 3)).toBe('2026-01-04');
    expect(addIstDaysStr('2026-02-27', 2)).toBe('2026-03-01');
  });
  it('produces N consecutive dates starting today', () => {
    const dates = upcomingIstDates(4, Date.parse('2026-01-01T00:30:00Z'));
    expect(dates).toEqual(['2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04']);
  });
  it('labels weekday/day/month in UTC so it is timezone-stable', () => {
    const l = weekdayLabel('2026-01-01');
    expect(l.dom).toBe('1');
    expect(l.mon).toBe('Jan');
    expect(l.dow).toBe('Thu');
  });
});

describe('countdown + money', () => {
  it('clamps expired holds to zero', () => {
    expect(countdownMs(1_000, 5_000)).toBe(0);
    expect(countdownMs(10_000, 4_000)).toBe(6_000);
  });
  it('formats mm:ss with padding', () => {
    expect(formatCountdown(0)).toBe('00:00');
    expect(formatCountdown(65_000)).toBe('01:05');
    expect(formatCountdown(600_000)).toBe('10:00');
  });
  it('formats rupees without decimals', () => {
    expect(formatMoney(99900)).toBe('₹999');
    expect(formatMoney(50000)).toBe('₹500');
  });
});

describe('error mapping', () => {
  it('maps known hold conflicts to friendly copy', () => {
    expect(mapHoldError('SLOT_TAKEN')).toContain('heartbeat');
    expect(mapHoldError('HOLD_LIMIT')).toContain('open holds');
    expect(mapHoldError(undefined)).toContain('try again');
  });
  it('maps known order conflicts to friendly copy', () => {
    expect(mapOrderError('HOLD_EXPIRED')).toContain('expired');
    expect(mapOrderError('NOPE')).toContain('try again');
  });
});

describe('pickBookableMode', () => {
  it('prefers CHAT, then VIDEO, then FOLLOW_UP', () => {
    expect(pickBookableMode([{ mode: 'VIDEO' }, { mode: 'CHAT' }])).toBe('CHAT');
    expect(pickBookableMode([{ mode: 'VIDEO' }])).toBe('VIDEO');
    expect(pickBookableMode([{ mode: 'FOLLOW_UP' }])).toBe('FOLLOW_UP');
    expect(pickBookableMode([])).toBe('CHAT');
  });
});
