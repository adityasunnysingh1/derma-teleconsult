import type { ReportKind, ReportStatus } from '@derma/contracts';
import { adminFetch } from './admin-api';

export interface ReportWire {
  id: string;
  kind: ReportKind;
  status: ReportStatus;
  requestedById: string | null;
  fromDate: string;
  toDate: string;
  params: Record<string, unknown>;
  rowCount: number | null;
  fileKey: string | null;
  error: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export interface ReportListResult {
  items: ReportWire[];
  total: number;
  page: number;
  pageSize: number;
}

export type ReportQuery = {
  kind?: ReportKind;
  status?: ReportStatus;
  page: number;
  pageSize: number;
};

export type CreateReportBody = {
  kind: ReportKind;
  fromDate: string;
  toDate: string;
  params?: Record<string, unknown>;
};

export type CompleteReportBody = {
  rowCount?: number;
  fileKey?: string;
};

export type FailReportBody = {
  error: string;
};

export function fetchReports(query: ReportQuery, signal?: AbortSignal): Promise<ReportListResult> {
  const p = new URLSearchParams();
  if (query.kind) p.set('kind', query.kind);
  if (query.status) p.set('status', query.status);
  p.set('page', String(query.page));
  p.set('pageSize', String(query.pageSize));
  return adminFetch<ReportListResult>(`/admin/reports?${p.toString()}`, { signal });
}

export function fetchReport(id: string, signal?: AbortSignal): Promise<ReportWire> {
  return adminFetch<ReportWire>(`/admin/reports/${encodeURIComponent(id)}`, { signal });
}

export function createReport(body: CreateReportBody, signal?: AbortSignal): Promise<ReportWire> {
  return adminFetch<ReportWire>('/admin/reports', { method: 'POST', body, signal });
}

export function startReport(id: string, signal?: AbortSignal): Promise<ReportWire> {
  return adminFetch<ReportWire>(`/admin/reports/${encodeURIComponent(id)}/start`, { method: 'POST', signal });
}

export function completeReport(id: string, body: CompleteReportBody, signal?: AbortSignal): Promise<ReportWire> {
  return adminFetch<ReportWire>(`/admin/reports/${encodeURIComponent(id)}/complete`, { method: 'POST', body, signal });
}

export function failReport(id: string, body: FailReportBody, signal?: AbortSignal): Promise<ReportWire> {
  return adminFetch<ReportWire>(`/admin/reports/${encodeURIComponent(id)}/fail`, { method: 'POST', body, signal });
}
