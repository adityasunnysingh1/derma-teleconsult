import { describe, expect, it } from 'vitest';
import type { AdminTrendPoint } from './admin-api';
import { bucketLabel, countOf, metricLabel, rupeesLabel, sumTrend } from './admin-analytics-format';

function point(overrides: Partial<AdminTrendPoint> = {}): AdminTrendPoint {
  return { bucket: '2026-12-24', appointmentsCreated: 1, consultationsCompleted: 2, revenueNetPaise: 1000, ...overrides };
}

describe('rupeesLabel', () => {
  it('converts paise to rupees with symbol', () => {
    expect(rupeesLabel(50000)).toContain('500');
    expect(rupeesLabel(0)).toContain('0');
  });
});

describe('bucketLabel', () => {
  it('labels week buckets', () => {
    expect(bucketLabel('week:2026-12-21')).toBe('Week of 2026-12-21');
  });
  it('passes day buckets', () => {
    expect(bucketLabel('2026-12-24')).toBe('2026-12-24');
  });
});

describe('sumTrend', () => {
  it('sums all metrics', () => {
    const t = sumTrend([point(), point({ appointmentsCreated: 3, consultationsCompleted: 4, revenueNetPaise: 2000 })]);
    expect(t.appointmentsCreated).toBe(4);
    expect(t.consultationsCompleted).toBe(6);
    expect(t.revenueNetPaise).toBe(3000);
  });
  it('handles empty', () => {
    const t = sumTrend([]);
    expect(t.appointmentsCreated).toBe(0);
    expect(t.revenueNetPaise).toBe(0);
  });
});

describe('metricLabel', () => {
  it('maps sort metrics', () => {
    expect(metricLabel('consultations')).toBe('Consultations');
    expect(metricLabel('rating')).toBe('Rating');
    expect(metricLabel('revenue')).toBe('Revenue');
  });
});

describe('countOf', () => {
  it('returns value or zero', () => {
    expect(countOf({ A: 5 }, 'A')).toBe(5);
    expect(countOf({ A: 5 }, 'B')).toBe(0);
  });
});