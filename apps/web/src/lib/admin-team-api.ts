import { API_BASE, ApiError } from './api';
import { adminFetch, getAdminToken } from './admin-api';

export type AdminRole = 'ADMIN' | 'SUPER_ADMIN';
export type AdminStatus = 'ACTIVE' | 'SUSPENDED';
export type InviteStatus = 'OUTSTANDING' | 'USED' | 'REVOKED' | 'EXPIRED';
export interface CreateInviteResult { id: string; code: string; role: AdminRole; email: string | null; expiresAt: string; }
export interface InviteRow { id: string; role: AdminRole; email: string | null; status: InviteStatus; expiresAt: string; createdAt: string; usedAt: string | null; revokedAt: string | null; createdByEmail: string | null; usedByEmail: string | null; }
export interface AdminRow { userId: string; email: string | null; accountStatus: string | null; role: AdminRole; status: AdminStatus; totpEnabled: boolean; lastLoginAt: string | null; createdAt: string; }
export interface RedeemInput { code: string; email: string; password: string; name: string; }
export interface RedeemResult { ok: true; email: string; role: AdminRole; }

export function createInvite(input: { role: AdminRole; email?: string; ttlHours: number; stepUpTotpCode?: string }): Promise<CreateInviteResult> { return adminFetch<CreateInviteResult>('/admin/invites', { method: 'POST', body: input }); }
export function listInvites(signal?: AbortSignal): Promise<InviteRow[]> { return adminFetch<InviteRow[]>('/admin/invites', { signal }); }
export function listAdmins(signal?: AbortSignal): Promise<AdminRow[]> { return adminFetch<AdminRow[]>('/admin/admins', { signal }); }
export function setAdminRole(userId: string, role: AdminRole): Promise<{ ok: true; role: AdminRole }> { return adminFetch(`/admin/admins/${encodeURIComponent(userId)}/role`, { method: 'POST', body: { role } }); }
export function suspendAdmin(userId: string): Promise<{ ok: true; status: AdminStatus }> { return adminFetch(`/admin/admins/${encodeURIComponent(userId)}/suspend`, { method: 'POST' }); }
export function reactivateAdmin(userId: string): Promise<{ ok: true; status: AdminStatus }> { return adminFetch(`/admin/admins/${encodeURIComponent(userId)}/reactivate`, { method: 'POST' }); }

export async function revokeInvite(id: string): Promise<{ ok: true }> {
  const token = getAdminToken();
  const res = await fetch(`${API_BASE}/admin/invites/${encodeURIComponent(id)}`, { method: 'DELETE', headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (res.status === 401) throw new ApiError(401, 'Admin session expired. Sign in again.');
  if (!res.ok && res.status !== 204) { let m = res.statusText || 'Request failed'; try { const b = (await res.json()) as Record<string, unknown>; if (typeof b.message === 'string') m = b.message; } catch { /* non-JSON */ } throw new ApiError(res.status, m); }
  return { ok: true };
}

export async function redeemInvite(input: RedeemInput): Promise<RedeemResult> {
  const res = await fetch(`${API_BASE}/admin/invites/redeem`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
  if (!res.ok) { let m = res.statusText || 'Redemption failed'; let c: string | undefined; try { const b = (await res.json()) as Record<string, unknown>; if (typeof b.message === 'string') m = b.message; if (typeof b.code === 'string') c = b.code; } catch { /* non-JSON */ } throw new ApiError(res.status, m, c); }
  return (await res.json()) as RedeemResult;
}