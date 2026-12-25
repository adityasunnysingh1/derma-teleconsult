import type { ReportStatus } from '@derma/contracts';

export function fmtDate(value: string | null | undefined): string {
  if (value == null || value === '') return '-';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? String(value) : d.toLocaleString();
}

export function canStart(status: ReportStatus): boolean {
  return status === 'PENDING';
}

export function canComplete(status: ReportStatus): boolean {
  return status === 'RUNNING';
}

export function canFail(status: ReportStatus): boolean {
  return status === 'RUNNING';
}
