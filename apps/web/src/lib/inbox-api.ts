import { api } from './api';

export interface InboxItem {
  id: string;
  channel: string;
  template: string;
  payload: unknown;
  status: string;
  readAt: string | null;
  createdAt: string;
}

export interface InboxListResult {
  items: InboxItem[];
  total: number;
  unread: number;
  page: number;
  pageSize: number;
}

export interface UnreadResult {
  unread: number;
}

export interface MarkReadResult {
  id: string;
  readAt: string;
  alreadyRead: boolean;
}

export interface ReadAllResult {
  updated: number;
}

export interface InboxQuery {
  unreadOnly?: boolean;
  page: number;
  pageSize: number;
}

export function fetchInbox(q: InboxQuery, signal?: AbortSignal): Promise<InboxListResult> {
  const params = new URLSearchParams();
  if (q.unreadOnly) params.set('unreadOnly', 'true');
  params.set('page', String(q.page));
  params.set('pageSize', String(q.pageSize));
  return api<InboxListResult>(`/notifications/me?${params.toString()}`, { signal });
}

export function fetchUnreadCount(signal?: AbortSignal): Promise<UnreadResult> {
  return api<UnreadResult>('/notifications/me/unread-count', { signal });
}

export function markRead(id: string): Promise<MarkReadResult> {
  return api<MarkReadResult>(`/notifications/${encodeURIComponent(id)}/read`, { method: 'PATCH' });
}

export function readAll(): Promise<ReadAllResult> {
  return api<ReadAllResult>('/notifications/me/read-all', { method: 'POST' });
}
