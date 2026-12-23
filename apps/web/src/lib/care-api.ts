import { api, apiForm } from './api';
import type {
  AssessmentCreateInput, AssessmentUpdateInput, CreateReviewInput,
  PatientProfileUpdateInput, SkinConcernValue,
} from '@derma/contracts';

export interface PatientDto {
  id: string; name: string; dob: string; gender: string; preferredLanguage: string;
  phone: string; email: string | null; photoKey: string | null;
  allergies: string[]; medications: string[];
  dermatologicalHistory: string | null; medicalHistory: string | null;
  updatedAt: string;
}

export interface Question {
  key: string; label: string; type?: string; kind?: string;
  required?: boolean; options?: string[]; multiple?: boolean;
  min?: number; max?: number; help?: string;
}

export interface QuestionnaireMeta {
  version: number; concerns: SkinConcernValue[]; questions: Question[]; disclaimer: string;
}

export interface AssessmentDto {
  id: string; patientId: string; concerns: string[]; otherConcern: string | null;
  questionnaireVersion: number; answers: unknown; status: string; redFlags: string[];
  submittedAt: string | null; consultationId: string | null; createdAt: string; updatedAt: string;
}

export interface AssessmentSubmitResult extends AssessmentDto {
  advice: 'PROCEED_TO_BOOKING' | 'URGENT_IN_PERSON_REVIEW';
  disclaimer: string;
}

export interface PageResult<T> { items: T[]; total: number; page: number; pageSize: number }

export interface ImageDto {
  id: string; assessmentId: string; kind: string; mimeType: string; sizeBytes: number;
  width: number; height: number; thumbWidth: number | null; thumbHeight: number | null;
  sha256: string; createdAt: string; contentUrl: string; thumbnailUrl: string;
}

export interface HistoryItem {
  consultationId: string; appointmentId: string; status: string; type: string;
  startsAt: string; completedAt: string | null; doctorName: string; specialization: string;
  patientId: string; patientName: string | null; diagnosis: string | null; prescriptionCount: number;
}

export interface ReviewOwnerDto {
  id: string; rating: number; comment: string | null; createdAt: string;
  consultationId: string; doctorId: string;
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

export interface FollowUpItem {
  id: string; code: string | null; doctorId: string; patientId: string;
  consultationType: string; status: string; startsAt: string; endsAt: string;
  followUpOfId: string | null; reminderSentAt: string | null;
  doctorName: string; specialization: string; patientName: string | null;
}

export function fetchPatient(): Promise<PatientDto> {
  return api<PatientDto>('/patients/me');
}

export function updatePatient(patch: PatientProfileUpdateInput): Promise<PatientDto> {
  return api<PatientDto>('/patients/me', { method: 'PATCH', body: patch });
}

export function fetchQuestionnaire(concerns: SkinConcernValue[], signal?: AbortSignal): Promise<QuestionnaireMeta> {
  return api<QuestionnaireMeta>(`/assessments/questionnaire?concerns=${concerns.join(',')}`, { signal, auth: false });
}

export function fetchGuidelines(signal?: AbortSignal): Promise<unknown> {
  return api<unknown>('/assessments/guidelines', { signal, auth: false });
}

export function createAssessment(input: AssessmentCreateInput): Promise<AssessmentDto> {
  return api<AssessmentDto>('/assessments', { method: 'POST', body: input });
}

export function updateAssessment(id: string, input: AssessmentUpdateInput): Promise<AssessmentDto> {
  return api<AssessmentDto>(`/assessments/${encodeURIComponent(id)}`, { method: 'PATCH', body: input });
}

export function listAssessments(page = 1, pageSize = 20, signal?: AbortSignal): Promise<PageResult<AssessmentDto>> {
  return api<PageResult<AssessmentDto>>(`/assessments?page=${page}&pageSize=${pageSize}`, { signal });
}

export function submitAssessment(id: string): Promise<AssessmentSubmitResult> {
  return api<AssessmentSubmitResult>(`/assessments/${encodeURIComponent(id)}/submit`, { method: 'POST' });
}

export function uploadAssessmentImage(assessmentId: string, kind: string, file: File): Promise<ImageDto & { deduplicated: boolean }> {
  const form = new FormData();
  form.append('kind', kind);
  form.append('file', file, file.name);
  return apiForm<ImageDto & { deduplicated: boolean }>(`/assessments/${encodeURIComponent(assessmentId)}/images`, form);
}

export function listAssessmentImages(assessmentId: string, signal?: AbortSignal): Promise<{ items: ImageDto[]; total: number }> {
  return api<{ items: ImageDto[]; total: number }>(`/assessments/${encodeURIComponent(assessmentId)}/images`, { signal });
}

export function deleteImage(id: string): Promise<{ id: string; status: string }> {
  return api<{ id: string; status: string }>(`/images/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function fetchHistory(page = 1, pageSize = 20, signal?: AbortSignal): Promise<PageResult<HistoryItem>> {
  return api<PageResult<HistoryItem>>(`/consultations/history?page=${page}&pageSize=${pageSize}`, { signal });
}

export function fetchConsultationReview(consultationId: string, signal?: AbortSignal): Promise<{ review: ReviewOwnerDto | null }> {
  return api<{ review: ReviewOwnerDto | null }>(`/consultations/${encodeURIComponent(consultationId)}/review`, { signal });
}

export function createReview(consultationId: string, input: CreateReviewInput): Promise<ReviewOwnerDto> {
  return api<ReviewOwnerDto>(`/consultations/${encodeURIComponent(consultationId)}/review`, { method: 'POST', body: input });
}

export function fetchPrescription(id: string, signal?: AbortSignal): Promise<PrescriptionDto> {
  return api<PrescriptionDto>(`/prescriptions/${encodeURIComponent(id)}`, { signal });
}

export function fetchMyFollowUps(page = 1, pageSize = 20, signal?: AbortSignal): Promise<PageResult<FollowUpItem>> {
  return api<PageResult<FollowUpItem>>(`/follow-ups/me?page=${page}&pageSize=${pageSize}`, { signal });
}
