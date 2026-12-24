import { api } from './api';

export type DoctorQueueScope = 'all' | 'today' | 'upcoming' | 'active';

export type DoctorQueueAction =
  | 'OPEN_CASE'
  | 'ACCEPT_CASE'
  | 'SCHEDULE_CASE'
  | 'START_CONSULTATION'
  | 'VIEW_SCHEDULE';

export type DoctorQueueStatus =
  | 'HELD'
  | 'BOOKED'
  | 'ACCEPTED'
  | 'SCHEDULED'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'NO_SHOW'
  | 'EXPIRED';

export type DoctorQueueConsultationType = 'CHAT' | 'VIDEO' | 'FOLLOW_UP';

export interface DoctorQueueItem {
  appointmentId: string;
  consultationId: string | null;
  patientId: string;
  patientName: string | null;
  patientPhone: string;
  consultationType: DoctorQueueConsultationType;
  status: DoctorQueueStatus;
  startsAt: string;
  endsAt: string;
  holdExpiresAt: string | null;
  appointmentCode: string | null;
  assessmentId: string | null;
  intakeSubmitted: boolean;
  imageCount: number;
  messageCount: number;
  lastMessageAt: string | null;
  isToday: boolean;
  isActive: boolean;
  action: DoctorQueueAction;
}

export interface DoctorQueueResponse {
  items: DoctorQueueItem[];
  total: number;
  scope: DoctorQueueScope;
  now: string;
}

export function fetchDoctorQueue(
  scope: DoctorQueueScope = 'all',
  limit = 50,
  signal?: AbortSignal,
): Promise<DoctorQueueResponse> {
  const params = new URLSearchParams();
  params.set('scope', scope);
  params.set('limit', String(limit));
  return api<DoctorQueueResponse>(`/doctors/me/queue?${params.toString()}`, { signal });
}
