import { api } from './api';
import type { PublicUser, RegisterInput, DiscoveryQuery } from '@derma/contracts';

export interface SessionResult {
  isNewUser: boolean;
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  user: PublicUser;
}

export interface RegistrationChallenge {
  isNewUser: true;
  registrationRequired: true;
  registrationToken: string;
}

export type VerifyResult = SessionResult | RegistrationChallenge;

export function isRegistrationChallenge(res: VerifyResult): res is RegistrationChallenge {
  return 'registrationRequired' in res && res.registrationRequired === true;
}

export function requestOtp(phone: string): Promise<unknown> {
  return api<unknown>('/auth/otp/request', { method: 'POST', body: { phone }, auth: false });
}

export function verifyOtp(phone: string, code: string): Promise<VerifyResult> {
  return api<VerifyResult>('/auth/otp/verify', { method: 'POST', body: { phone, code }, auth: false });
}

export function register(input: RegisterInput): Promise<SessionResult> {
  return api<SessionResult>('/auth/register', { method: 'POST', body: input, auth: false });
}

export function refreshSession(refreshToken: string): Promise<SessionResult> {
  return api<SessionResult>('/auth/refresh', { method: 'POST', body: { refreshToken }, auth: false });
}

export function fetchMe(): Promise<PublicUser> {
  return api<PublicUser>('/auth/me');
}

export function logoutSession(refreshToken: string): Promise<{ success: boolean }> {
  return api<{ success: boolean }>('/auth/logout', { method: 'POST', body: { refreshToken }, auth: false });
}

export interface DoctorCard {
  id: string;
  name: string;
  specialization: string;
  qualifications: string;
  experienceYears: number;
  languages: string[];
  gender: string | null;
  bio: string | null;
  isAccepting: boolean;
  ratingAvg: number | null;
  ratingCount: number;
  fees: Array<{ mode: string; amountPaise: number }>;
}

export interface DiscoveryResult {
  items: DoctorCard[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export function searchDoctors(query: DiscoveryQuery, signal?: AbortSignal): Promise<DiscoveryResult> {
  const params = new URLSearchParams();
  if (query.q) params.set('q', query.q);
  if (query.specialization) params.set('specialization', query.specialization);
  if (query.language) params.set('language', query.language);
  if (query.gender) params.set('gender', query.gender);
  if (query.experienceMin !== undefined) params.set('experienceMin', String(query.experienceMin));
  if (query.mode) params.set('mode', query.mode);
  if (query.maxFeePaise !== undefined) params.set('maxFeePaise', String(query.maxFeePaise));
  if (query.isAccepting !== undefined) params.set('isAccepting', String(query.isAccepting));
  if (query.sort) params.set('sort', query.sort);
  params.set('page', String(query.page));
  params.set('pageSize', String(query.pageSize));

  return api<DiscoveryResult>(`/doctors/search?${params.toString()}`, { signal, auth: false });
}
