import { API_BASE, ApiError } from './api';

const ADMIN_TOKEN_KEY = 'derma.adminToken';

export type VerificationStatus = 'PENDING' | 'UNDER_REVIEW' | 'APPROVED' | 'REJECTED';

export interface AdminDoctorDocument {
  id: string;
  kind: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}

export interface AdminDoctorDto {
  id: string;
  name: string;
  specialization: string;
  qualifications: string;
  experienceYears: number;
  verificationStatus: VerificationStatus;
  verificationNote: string | null;
  isAccepting: boolean;
  accountStatus: string;
  documents: AdminDoctorDocument[];
}

export interface AdminDoctorListResult {
  items: AdminDoctorDto[];
  total: number;
  page: number;
  pageSize: number;
}

export interface AdminSession {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  user: { id: string; role: string; name?: string | null; email?: string | null; phone?: string };
}

export function getAdminToken(): string | null {
  try { return sessionStorage.getItem(ADMIN_TOKEN_KEY); } catch { return null; }
}

export function setAdminToken(token: string | null): void {
  try {
    if (token) sessionStorage.setItem(ADMIN_TOKEN_KEY, token);
    else sessionStorage.removeItem(ADMIN_TOKEN_KEY);
  } catch { /* storage unavailable */ }
}

export function hasAdminSession(): boolean {
  return getAdminToken() !== null;
}

export async function adminFetch<T>(
  path: string,
  options: { method?: 'GET' | 'POST'; body?: unknown; signal?: AbortSignal } = {},
): Promise<T> {
  const token = getAdminToken();
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${API_BASE}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    signal: options.signal,
  });
  if (res.status === 401) {
    setAdminToken(null);
    throw new ApiError(401, 'Admin session expired. Sign in again.');
  }
  if (!res.ok) {
    let message = res.statusText || 'Request failed';
    let code: string | undefined;
    try {
      const b = (await res.json()) as Record<string, unknown>;
      if (typeof b.message === 'string') message = b.message;
      if (typeof b.code === 'string') code = b.code;
    } catch { /* non-JSON */ }
    throw new ApiError(res.status, message, code);
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

export function adminLogin(input: { email: string; password: string; totpCode?: string }): Promise<AdminSession> {
  return adminFetch<AdminSession>('/admin/auth/login', { method: 'POST', body: input });
}

export function fetchAdminDoctors(
  query: { status?: VerificationStatus; page: number; pageSize: number },
  signal?: AbortSignal,
): Promise<AdminDoctorListResult> {
  const params = new URLSearchParams();
  if (query.status) params.set('status', query.status);
  params.set('page', String(query.page));
  params.set('pageSize', String(query.pageSize));
  return adminFetch<AdminDoctorListResult>(`/admin/doctors?${params.toString()}`, { signal });
}

export function reviewDoctor(id: string): Promise<unknown> {
  return adminFetch<unknown>(`/admin/doctors/${encodeURIComponent(id)}/review`, { method: 'POST' });
}
export function approveDoctor(id: string): Promise<unknown> {
  return adminFetch<unknown>(`/admin/doctors/${encodeURIComponent(id)}/approve`, { method: 'POST' });
}
export function rejectDoctor(id: string, note: string): Promise<unknown> {
  return adminFetch<unknown>(`/admin/doctors/${encodeURIComponent(id)}/reject`, { method: 'POST', body: { note } });
}
export function suspendDoctor(id: string): Promise<unknown> {
  return adminFetch<unknown>(`/admin/doctors/${encodeURIComponent(id)}/suspend`, { method: 'POST' });
}
export function reactivateDoctor(id: string): Promise<unknown> {
  return adminFetch<unknown>(`/admin/doctors/${encodeURIComponent(id)}/reactivate`, { method: 'POST' });
}
export interface AdminOverviewResult {
  generatedAt: string;
  totals: {
    users: { byRole: Record<string, number>; total: number };
    doctors: { byVerificationStatus: Record<string, number>; approvedAndAccepting: number };
    appointments: { byStatus: Record<string, number>; total: number };
    consultations: { completed: number };
    reviews: { count: number; ratingAvg: number | null };
    payments: { requiresRefund: number };
  };
  window: {
    days: number;
    from: string;
    to: string;
    appointmentsCreated: number;
    consultationsCompleted: number;
    paymentsByStatus: Record<string, number>;
    revenue: { capturedPayments: number; grossPaise: number; refundedPaise: number; netPaise: number; currency: string };
  };
}

export interface AdminTrendPoint {
  bucket: string;
  appointmentsCreated: number;
  consultationsCompleted: number;
  revenueNetPaise: number;
}

export interface AdminTrendResult {
  window: { days: number; bucket: 'day' | 'week'; from: string; to: string; currency: string };
  points: AdminTrendPoint[];
}

export type TopDoctorsSort = 'consultations' | 'rating' | 'revenue';

export interface AdminTopDoctorItem {
  doctorId: string;
  name: string;
  specialization: string;
  value: number;
  consultationsCompleted: number;
  ratingAvg: number | null;
  ratingCount: number;
  revenueNetPaise: number;
}

export interface AdminTopDoctorsResult {
  window: { days: number; from: string; to: string; sortBy: TopDoctorsSort; limit: number; currency: string };
  items: AdminTopDoctorItem[];
}

export function fetchAdminOverview(days: number, signal?: AbortSignal): Promise<AdminOverviewResult> {
  return adminFetch<AdminOverviewResult>(`/admin/analytics/overview?days=${days}`, { signal });
}

export function fetchAdminTrend(q: { days: number; bucket: 'day' | 'week' }, signal?: AbortSignal): Promise<AdminTrendResult> {
  const p = new URLSearchParams();
  p.set('days', String(q.days));
  p.set('bucket', q.bucket);
  return adminFetch<AdminTrendResult>(`/admin/analytics/trend?${p.toString()}`, { signal });
}

export function fetchAdminTopDoctors(
  q: { days: number; limit: number; sortBy: TopDoctorsSort },
  signal?: AbortSignal,
): Promise<AdminTopDoctorsResult> {
  const p = new URLSearchParams();
  p.set('days', String(q.days));
  p.set('limit', String(q.limit));
  p.set('sortBy', q.sortBy);
  return adminFetch<AdminTopDoctorsResult>(`/admin/analytics/top-doctors?${p.toString()}`, { signal });
}
