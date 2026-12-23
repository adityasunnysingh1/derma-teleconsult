import { api } from './api';
import type { ConsultationModeValue, CreatePaymentOrderInput, HoldInput } from '@derma/contracts';

export interface SlotItem { startsAt: string; endsAt: string; available: boolean }
export interface SlotDay { date: string; slotMinutes: number; slots: SlotItem[] }
export interface SlotsResult { doctorId: string; timezone: string; days: SlotDay[] }

export interface CatalogFee { mode: string; amountPaise: number }
export interface CatalogDoctor {
  id: string; name: string; specialization: string; experienceYears: number;
  languages: string[]; isAccepting: boolean; ratingAvg: number | null; ratingCount: number;
  fees: CatalogFee[];
}
export interface CatalogResult { items: CatalogDoctor[]; total: number }

export interface HoldResult {
  id: string;
  status?: string;
  holdExpiresAt?: string | null;
  startsAt?: string;
  endsAt?: string;
}

export interface PaymentOrderResult {
  id: string;
  appointmentId?: string;
  amountPaise: number;
  currency: string;
  status: string;
  providerOrderId: string;
  appointmentCode?: string;
  clientSecret?: string;
}

export interface PaymentStatusResult {
  id: string;
  status: string;
  amountPaise: number;
  currency: string;
  requiresRefund?: boolean;
  failureReason?: string | null;
}

export function fetchCatalog(mode?: ConsultationModeValue, signal?: AbortSignal): Promise<CatalogResult> {
  const qs = mode ? `?mode=${encodeURIComponent(mode)}` : '';
  return api<CatalogResult>(`/doctors${qs}`, { signal, auth: false });
}

export function fetchSlots(doctorId: string, date: string, signal?: AbortSignal): Promise<SlotsResult> {
  return api<SlotsResult>(`/doctors/${encodeURIComponent(doctorId)}/slots?date=${encodeURIComponent(date)}`, { signal, auth: false });
}

export function holdSlot(input: HoldInput): Promise<HoldResult> {
  return api<HoldResult>('/appointments/hold', { method: 'POST', body: input });
}

export function releaseHold(id: string): Promise<unknown> {
  return api<unknown>(`/appointments/${encodeURIComponent(id)}/release`, { method: 'POST' });
}

export function createPaymentOrder(appointmentId: string, body: CreatePaymentOrderInput): Promise<PaymentOrderResult> {
  return api<PaymentOrderResult>(`/appointments/${encodeURIComponent(appointmentId)}/payment-order`, { method: 'POST', body });
}

export function paymentStatus(id: string, signal?: AbortSignal): Promise<PaymentStatusResult> {
  return api<PaymentStatusResult>(`/payments/${encodeURIComponent(id)}`, { signal });
}
