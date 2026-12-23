import { API_BASE, api, apiForm } from './api';

export type ChatKind = 'TEXT' | 'IMAGE' | 'DOCUMENT' | 'IMAGE_REQUEST';

export interface ChatMsg {
  id: string;
  consultationId: string;
  senderId: string;
  senderRole: string;
  kind: ChatKind;
  body: string | null;
  attachmentId: string | null;
  createdAt: string;
  attachmentUrl: string | null;
}

export interface ChatListResult {
  items: ChatMsg[];
  chatOpen: boolean;
}

export interface ListParams {
  after?: string;
  limit?: number;
}

export function fetchMessages(consultationId: string, params: ListParams = {}, signal?: AbortSignal): Promise<ChatListResult> {
  const qs = new URLSearchParams();
  if (params.after) qs.set('after', params.after);
  qs.set('limit', String(params.limit ?? 50));
  return api<ChatListResult>(`/consultations/${encodeURIComponent(consultationId)}/messages?${qs.toString()}`, { signal });
}

export function sendText(consultationId: string, text: string): Promise<ChatMsg> {
  return api<ChatMsg>(`/consultations/${encodeURIComponent(consultationId)}/messages`, { method: 'POST', body: { text } });
}

export function sendAttachment(consultationId: string, file: File): Promise<ChatMsg> {
  const form = new FormData();
  form.append('file', file, file.name);
  return apiForm<ChatMsg>(`/consultations/${encodeURIComponent(consultationId)}/attachments`, form);
}

export function requestImages(consultationId: string, note?: string): Promise<ChatMsg> {
  return api<ChatMsg>(`/consultations/${encodeURIComponent(consultationId)}/request-images`, {
    method: 'POST',
    body: note && note.trim() ? { note: note.trim() } : {},
  });
}

// Strips the /api/v1 prefix exactly once and only appends ?variant= when the URL
// doesn't already carry one (image DTOs bake the variant in; chat DTOs don't).
export function attachmentContentPath(attachmentUrl: string, variant: 'original' | 'thumbnail'): string {
  const rel = attachmentUrl.startsWith(API_BASE) ? attachmentUrl.slice(API_BASE.length) : attachmentUrl;
  if (/[?&]variant=/.test(rel)) return rel;
  return `${rel}?variant=${variant}`;
}
