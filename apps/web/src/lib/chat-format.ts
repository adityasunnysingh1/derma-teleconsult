import { CHAT_LIMITS } from '@derma/contracts';
import type { ChatMsg, ChatKind } from './chat-api';

const IST_OFFSET_MS = (5 * 60 + 30) * 60_000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function mergeMessages(prev: ChatMsg[], incoming: ChatMsg[]): ChatMsg[] {
  const byId = new Map<string, ChatMsg>();
  for (const m of prev) byId.set(m.id, m);
  for (const m of incoming) byId.set(m.id, m);
  return [...byId.values()].sort((a, b) => {
    const t = Date.parse(a.createdAt) - Date.parse(b.createdAt);
    return t !== 0 ? t : a.id.localeCompare(b.id);
  });
}

export function nextCursor(items: ChatMsg[]): string | undefined {
  const last = items[items.length - 1];
  return last ? last.createdAt : undefined;
}

export function resolveChatLink(payload: unknown): string | null {
  if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
    const id = (payload as Record<string, unknown>).consultationId;
    if (typeof id === 'string' && id.trim()) return id.trim();
  }
  return null;
}

export function classifyKind(kind: ChatKind): { label: string; icon: string } {
  if (kind === 'IMAGE') return { label: 'Photo', icon: '🖼️' };
  if (kind === 'DOCUMENT') return { label: 'Document', icon: '📄' };
  if (kind === 'IMAGE_REQUEST') return { label: 'Photos requested', icon: '📷' };
  return { label: 'Message', icon: '💬' };
}

export interface ClientFileCheck { name: string; size: number; type: string }

const ALLOWED_EXT = ['jpg', 'jpeg', 'png', 'webp', 'pdf'];
const ALLOWED_MIME = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

export function validateAttachmentClient(file: ClientFileCheck): { ok: boolean; error?: string } {
  if (file.size <= 0) return { ok: false, error: 'That file is empty.' };
  if (file.size > CHAT_LIMITS.MAX_BYTES) return { ok: false, error: 'Maximum attachment size is 10 MB.' };
  const ext = (file.name.split('.').pop() ?? '').toLowerCase();
  const typeOk = ALLOWED_MIME.includes(file.type.toLowerCase());
  const extOk = ALLOWED_EXT.includes(ext);
  if (!typeOk && !extOk) return { ok: false, error: 'Only JPEG, PNG, WebP or PDF attachments are accepted.' };
  return { ok: true };
}

function istDayKey(iso: string): string | null {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  return new Date(t + IST_OFFSET_MS).toISOString().slice(0, 10);
}

export function dayHeading(iso: string, nowMs: number = Date.now()): string {
  const key = istDayKey(iso);
  if (!key) return '';
  const today = new Date(nowMs + IST_OFFSET_MS).toISOString().slice(0, 10);
  const yesterday = new Date(nowMs + IST_OFFSET_MS - 86_400_000).toISOString().slice(0, 10);
  if (key === today) return 'Today';
  if (key === yesterday) return 'Yesterday';
  const d = new Date(`${key}T00:00:00Z`);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()] ?? ''} ${d.getUTCFullYear()}`.trim();
}

export function sameDay(a: string, b: string): boolean {
  const ka = istDayKey(a);
  const kb = istDayKey(b);
  return ka !== null && ka === kb;
}
