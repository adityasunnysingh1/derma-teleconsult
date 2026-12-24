import { api } from './api';
import type {
  AcceptingInput,
  AvailabilityExceptionInput,
  AvailabilityRuleInput,
  ConsultationModeValue,
  FeesInput,
} from '@derma/contracts';

export interface MinuteWindow {
  startMinute: number;
  endMinute: number;
}

export interface AvailabilityRuleDto {
  id: string;
  doctorId: string;
  dayOfWeek: number;
  startMinute: number;
  endMinute: number;
  slotMinutes: number;
  breaks: MinuteWindow[] | null;
}

export interface AvailabilityExceptionDto {
  id: string;
  doctorId: string;
  date: string;
  kind: 'HOLIDAY' | 'CUSTOM_HOURS';
  windows: MinuteWindow[] | null;
  note: string | null;
}

export interface DoctorFeeDto {
  id: string;
  doctorId: string;
  mode: ConsultationModeValue;
  amountPaise: number;
}

export interface DoctorPracticeStatusDto {
  isAccepting: boolean;
  verificationStatus: string;
  accountStatus?: string;
  name?: string;
}

export interface DeleteResult {
  success: boolean;
}

export function fetchRules(signal?: AbortSignal): Promise<AvailabilityRuleDto[]> {
  return api<AvailabilityRuleDto[]>('/doctors/me/availability/rules', { signal });
}

export function createRule(input: AvailabilityRuleInput): Promise<AvailabilityRuleDto> {
  return api<AvailabilityRuleDto>('/doctors/me/availability/rules', { method: 'POST', body: input });
}

export function deleteRule(id: string): Promise<DeleteResult> {
  return api<DeleteResult>(`/doctors/me/availability/rules/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function fetchExceptions(signal?: AbortSignal): Promise<AvailabilityExceptionDto[]> {
  return api<AvailabilityExceptionDto[]>('/doctors/me/availability/exceptions', { signal });
}

export function setException(input: AvailabilityExceptionInput): Promise<AvailabilityExceptionDto> {
  return api<AvailabilityExceptionDto>('/doctors/me/availability/exceptions', { method: 'POST', body: input });
}

export function deleteException(id: string): Promise<DeleteResult> {
  return api<DeleteResult>(`/doctors/me/availability/exceptions/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function fetchFees(signal?: AbortSignal): Promise<DoctorFeeDto[]> {
  return api<DoctorFeeDto[]>('/doctors/me/fees', { signal });
}

export function setFees(input: FeesInput): Promise<DoctorFeeDto[]> {
  return api<DoctorFeeDto[]>('/doctors/me/fees', { method: 'PUT', body: input });
}

export function fetchPracticeStatus(signal?: AbortSignal): Promise<DoctorPracticeStatusDto> {
  return api<DoctorPracticeStatusDto>('/doctors/me', { signal });
}

export function setAccepting(input: AcceptingInput): Promise<DoctorPracticeStatusDto> {
  return api<DoctorPracticeStatusDto>('/doctors/me/accepting', { method: 'POST', body: input });
}