import { describe, expect, it } from 'vitest';
import { CHAT_LIMITS } from '@derma/contracts';
import { classifyKind, dayHeading, mergeMessages, nextCursor, resolveChatLink, sameDay, validateAttachmentClient } from './chat-format';
import type { ChatMsg } from './chat-api';

function msg(id: string, createdAt: string, over: Partial<ChatMsg> = {}): ChatMsg {
  return {
    id, consultationId: 'c1', senderId: 'u1', senderRole: 'PATIENT', kind: 'TEXT',
    body: 'x', attachmentId: null, createdAt, attachmentUrl: null, ...over,
  };
}

describe('mergeMessages', () => {
  it('dedupes by id and sorts ascending by createdAt', () => {
    const a = msg('1', '2026-01-01T10:00:00.000Z');
    const b = msg('2', '2026-01-01T11:00:00.000Z');
    const merged = mergeMessages([b], [a, b]);
    expect(merged.map((m) => m.id)).toEqual(['1', '2']);
  });
  it('server copy wins over optimistic temp for same id', () => {
    const temp = msg('tmp', '2026-01-01T09:00:00.000Z', { body: 'optimistic' });
    const real = msg('tmp', '2026-01-01T09:00:00.000Z', { body: 'server' });
    const merged = mergeMessages([temp], [real]);
    expect(merged).toHaveLength(1);
    expect(merged[0]?.body).toBe('server');
  });
});

describe('nextCursor', () => {
  it('returns the latest createdAt or undefined', () => {
    expect(nextCursor([])).toBeUndefined();
    expect(nextCursor([msg('1', '2026-01-01T10:00:00.000Z'), msg('2', '2026-01-01T12:00:00.000Z')])).toBe('2026-01-01T12:00:00.000Z');
  });
});

describe('resolveChatLink', () => {
  it('extracts a string consultationId from payload', () => {
    expect(resolveChatLink({ consultationId: ' abc ', messageId: 'm' })).toBe('abc');
  });
  it('returns null when absent or non-string', () => {
    expect(resolveChatLink({})).toBeNull();
    expect(resolveChatLink({ consultationId: 123 })).toBeNull();
    expect(resolveChatLink(null)).toBeNull();
    expect(resolveChatLink([1, 2])).toBeNull();
  });
});

describe('classifyKind', () => {
  it('maps every kind', () => {
    expect(classifyKind('IMAGE').icon).toBe('🖼️');
    expect(classifyKind('DOCUMENT').label).toBe('Document');
    expect(classifyKind('IMAGE_REQUEST').label).toContain('requested');
    expect(classifyKind('TEXT').icon).toBe('💬');
  });
});

describe('validateAttachmentClient', () => {
  it('rejects empty and oversized files', () => {
    expect(validateAttachmentClient({ name: 'a.jpg', size: 0, type: 'image/jpeg' }).ok).toBe(false);
    expect(validateAttachmentClient({ name: 'a.jpg', size: CHAT_LIMITS.MAX_BYTES + 1, type: 'image/jpeg' }).error).toContain('10 MB');
  });
  it('accepts allowed mime or extension', () => {
    expect(validateAttachmentClient({ name: 'a.jpg', size: 1000, type: 'image/jpeg' }).ok).toBe(true);
    expect(validateAttachmentClient({ name: 'scan.pdf', size: 1000, type: '' }).ok).toBe(true);
  });
  it('rejects disallowed types', () => {
    const r = validateAttachmentClient({ name: 'evil.exe', size: 1000, type: 'application/x-msdownload' });
    expect(r.ok).toBe(false);
    expect(r.error).toContain('JPEG');
  });
});

describe('dayHeading + sameDay (fixed clock)', () => {
  const now = Date.parse('2026-01-15T12:00:00Z'); // 17:30 IST
  it('labels Today / Yesterday / dated', () => {
    expect(dayHeading('2026-01-15T05:00:00Z', now)).toBe('Today');       // 10:30 IST same day
    expect(dayHeading('2026-01-14T18:00:00Z', now)).toBe('Yesterday');   // 23:30 IST prev day
    expect(dayHeading('2026-01-10T06:00:00Z', now)).toBe('10 Jan 2026');
  });
  it('rolls the IST calendar across the midnight boundary', () => {
    // 2026-01-14T19:00:00Z == 2026-01-15 00:30 IST -> Today, not Yesterday
    expect(dayHeading('2026-01-14T19:00:00Z', now)).toBe('Today');
  });
  it('groups messages that share an IST day', () => {
    expect(sameDay('2026-01-15T01:00:00Z', '2026-01-15T15:00:00Z')).toBe(true);
    expect(sameDay('2026-01-14T19:00:00Z', '2026-01-15T01:00:00Z')).toBe(true); // both 15 Jan IST
    expect(sameDay('2026-01-14T18:00:00Z', '2026-01-15T01:00:00Z')).toBe(false);
  });
});
