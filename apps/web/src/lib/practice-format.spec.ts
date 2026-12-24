import { describe, expect, it } from 'vitest';
import type { AvailabilityExceptionDto, AvailabilityRuleDto } from './practice-api';
import {
  dayLabel,
  hhmmToMinute,
  minuteToHhmm,
  paiseToRupees,
  ruleWindowError,
  rulesOverlap,
  rupeesToPaise,
  summarizeException,
  summarizeRule,
} from './practice-format';

function rule(overrides: Partial<AvailabilityRuleDto> = {}): AvailabilityRuleDto {
  return {
    id: 'r1',
    doctorId: 'd1',
    dayOfWeek: 1,
    startMinute: 540,
    endMinute: 1020,
    slotMinutes: 30,
    breaks: [],
    ...overrides,
  };
}

function ex(overrides: Partial<AvailabilityExceptionDto> = {}): AvailabilityExceptionDto {
  return {
    id: 'e1',
    doctorId: 'd1',
    date: '2026-12-24T00:00:00.000Z',
    kind: 'HOLIDAY',
    windows: null,
    note: null,
    ...overrides,
  };
}

describe('minuteToHhmm / hhmmToMinute', () => {
  it('formats minutes', () => {
    expect(minuteToHhmm(0)).toBe('00:00');
    expect(minuteToHhmm(540)).toBe('09:00');
    expect(minuteToHhmm(1020)).toBe('17:00');
    expect(minuteToHhmm(1440)).toBe('24:00');
  });
  it('parses hh:mm', () => {
    expect(hhmmToMinute('09:00')).toBe(540);
    expect(hhmmToMinute('24:00')).toBe(1440);
    expect(hhmmToMinute('9:30')).toBe(570);
  });
  it('rejects bad input', () => {
    expect(hhmmToMinute('abc')).toBeNull();
    expect(hhmmToMinute('25:00')).toBeNull();
    expect(hhmmToMinute('10:60')).toBeNull();
  });
});

describe('dayLabel', () => {
  it('maps weekday indexes', () => {
    expect(dayLabel(0)).toBe('Sun');
    expect(dayLabel(1)).toBe('Mon');
    expect(dayLabel(6)).toBe('Sat');
  });
});

describe('ruleWindowError', () => {
  it('accepts a valid window', () => {
    expect(ruleWindowError(540, 1020, 30)).toBeNull();
  });
  it('rejects inverted window', () => {
    expect(ruleWindowError(1020, 540, 30)).not.toBeNull();
  });
  it('rejects bad slot length', () => {
    expect(ruleWindowError(540, 1020, 3)).not.toBeNull();
    expect(ruleWindowError(540, 1020, 200)).not.toBeNull();
  });
  it('rejects window shorter than a slot', () => {
    expect(ruleWindowError(540, 560, 30)).not.toBeNull();
  });
});

describe('rulesOverlap', () => {
  it('detects same-day overlap', () => {
    expect(rulesOverlap(rule(), rule({ id: 'r2', startMinute: 1000, endMinute: 1100 }))).toBe(true);
  });
  it('ignores different days', () => {
    expect(rulesOverlap(rule(), rule({ id: 'r2', dayOfWeek: 2, startMinute: 1000, endMinute: 1100 }))).toBe(false);
  });
  it('ignores touching windows', () => {
    expect(rulesOverlap(rule(), rule({ id: 'r2', startMinute: 1020, endMinute: 1100 }))).toBe(false);
  });
});

describe('summarizeRule / summarizeException', () => {
  it('summarizes a rule', () => {
    const s = summarizeRule(rule());
    expect(s).toContain('Mon');
    expect(s).toContain('09:00-17:00');
    expect(s).toContain('30 min slots');
  });
  it('summarizes holiday', () => {
    expect(summarizeException(ex())).toContain('2026-12-24');
    expect(summarizeException(ex())).toContain('Holiday');
  });
  it('summarizes custom hours', () => {
    const s = summarizeException(ex({ kind: 'CUSTOM_HOURS', windows: [{ startMinute: 600, endMinute: 720 }] }));
    expect(s).toContain('Custom hours');
    expect(s).toContain('10:00-12:00');
  });
});

describe('paise/rupees', () => {
  it('converts both ways', () => {
    expect(paiseToRupees(50000)).toBe(500);
    expect(rupeesToPaise(500)).toBe(50000);
    expect(rupeesToPaise(0)).toBe(0);
  });
});