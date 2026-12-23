import { api } from './api';
import type { CancelInput, CreatePrescriptionInput, RecordAssessmentInput } from '@derma/contracts';

export interface CaseAppointment {
  id: string; code: string; type: string; startsAt: string; endsAt: string; status: string;
}

export interface CaseConsultation {
  id: string; appointmentId: string; doctorId: string; patientId: string; type: string;
  assessmentText: string | null; diagnosis: string | null; severity: number | null;
  treatmentRecommendation: string | null; advice: string | null;
  recommendInPerson: boolean; inPersonReason: string | null;
  startedAt: string | null; completedAt: string | null;
}

export interface CasePatient {
  id: string; name: string; dob: string; gender: string;
  phone: string; email: string | null; photoKey: string | null;
  allergies: string[]; medications: string[];
  dermatologicalHistory: string | null; medicalHistory: string | null;
}

export interface CaseAssessment {
  id: string; concerns: string[]; otherConcern: string | null;
  questionnaireVersion: number; answers: unknown;
  status: string; redFlags: string[]; submittedAt: string | null;
}

export interface CaseImage {
  id: string; kind: string; width: number; height: number;
  contentUrl: string; thumbnailUrl: string;
}

export interface CasePriorConsultation {
  id: string; doctorName: string; specialization: string;
  startsAt: string; type: string; paymentStatus: string | null;
}

export interface CaseViewResult {
  appointment: CaseAppointment;
  consultation: CaseConsultation;
  patient: CasePatient | null;
  assessment: CaseAssessment | null;
  images: CaseImage[];
  priorConsultations: CasePriorConsultation[];
}

export interface LifecycleResult {
  appointment: { id: string; status: string; code: string; startsAt: string; endsAt: string } | null;
  consultation: CaseConsultation | null;
}

export interface PrescriptionMedicine {
  id: string; name: string; dosage: string; frequency: string;
  duration: string | null; instructions: string | null;
}

export interface PrescriptionDto {
  id: string; consultationId: string; doctorId: string; patientId: string; date: string;
  assessmentSummary: string | null; instructions: string | null;
  followUpNote: string | null; followUpAt: string | null;
  medicines: PrescriptionMedicine[]; downloadUrl: string;
}

export function fetchCase(appointmentId: string, signal?: AbortSignal): Promise<CaseViewResult> {
  return api<CaseViewResult>(`/doctors/consultations/${encodeURIComponent(appointmentId)}/case`, { signal });
}

export function accept(appointmentId: string): Promise<LifecycleResult> {
  return api<LifecycleResult>(`/doctors/consultations/${encodeURIComponent(appointmentId)}/accept`, { method: 'POST' });
}

export function schedule(appointmentId: string): Promise<LifecycleResult> {
  return api<LifecycleResult>(`/doctors/consultations/${encodeURIComponent(appointmentId)}/schedule`, { method: 'POST' });
}

export function start(appointmentId: string): Promise<LifecycleResult> {
  return api<LifecycleResult>(`/doctors/consultations/${encodeURIComponent(appointmentId)}/start`, { method: 'POST' });
}

export function complete(appointmentId: string): Promise<LifecycleResult> {
  return api<LifecycleResult>(`/doctors/consultations/${encodeURIComponent(appointmentId)}/complete`, { method: 'POST' });
}

export function noShow(appointmentId: string): Promise<LifecycleResult> {
  return api<LifecycleResult>(`/doctors/consultations/${encodeURIComponent(appointmentId)}/no-show`, { method: 'POST' });
}

export function cancelByDoctor(appointmentId: string, input: CancelInput): Promise<LifecycleResult> {
  return api<LifecycleResult>(`/doctors/consultations/${encodeURIComponent(appointmentId)}/cancel`, { method: 'POST', body: input });
}

export function recordAssessment(appointmentId: string, input: RecordAssessmentInput): Promise<LifecycleResult> {
  return api<LifecycleResult>(`/doctors/consultations/${encodeURIComponent(appointmentId)}/assessment`, { method: 'PATCH', body: input });
}

export function createPrescription(appointmentId: string, input: CreatePrescriptionInput): Promise<PrescriptionDto> {
  return api<PrescriptionDto>(`/doctors/consultations/${encodeURIComponent(appointmentId)}/prescription`, { method: 'POST', body: input });
}

export function listPrescriptions(appointmentId: string, signal?: AbortSignal): Promise<{ items: PrescriptionDto[] }> {
  return api<{ items: PrescriptionDto[] }>(`/doctors/consultations/${encodeURIComponent(appointmentId)}/prescription`, { signal });
}
