import type { AdminTrendPoint, TopDoctorsSort } from './admin-api';

export interface TrendTotals {
  appointmentsCreated: number;
  consultationsCompleted: number;
  revenueNetPaise: number;
}

export function rupeesLabel(paise: number): string {
  const rupees = Math.round(paise) / 100;
  return `\u20b9${rupees.toLocaleString('en-IN')}`;
}

export function bucketLabel(bucket: string): string {
  return bucket.startsWith('week:') ? `Week of ${bucket.slice(5)}` : bucket;
}

export function sumTrend(points: AdminTrendPoint[]): TrendTotals {
  const t: TrendTotals = { appointmentsCreated: 0, consultationsCompleted: 0, revenueNetPaise: 0 };
  for (const p of points) {
    t.appointmentsCreated += p.appointmentsCreated;
    t.consultationsCompleted += p.consultationsCompleted;
    t.revenueNetPaise += p.revenueNetPaise;
  }
  return t;
}

export function metricLabel(sortBy: TopDoctorsSort): string {
  switch (sortBy) {
    case 'consultations': return 'Consultations';
    case 'rating': return 'Rating';
    case 'revenue': return 'Revenue';
    default: return sortBy;
  }
}

export function countOf(record: Record<string, number>, key: string): number {
  return record[key] ?? 0;
}