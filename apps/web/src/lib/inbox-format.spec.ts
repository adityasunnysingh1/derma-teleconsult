import { describe, expect, it } from 'vitest';
import { formatPayloadBody, relativeTime, resolveTemplate } from './inbox-format';

describe('relativeTime', () => {
  const now = Date.UTC(2026, 0, 1, 12, 0, 0);
  it('formats past and future relative to a fixed clock', () => {
    expect(relativeTime(new Date(now - 5 * 60_000).toISOString(), now)).toBe('5 minutes ago');
    expect(relativeTime(new Date(now + 2 * 3_600_000).toISOString(), now)).toBe('in 2 hours');
  });
  it('returns empty string for invalid input', () => {
    expect(relativeTime('not-a-date', now)).toBe('');
  });
});

describe('resolveTemplate', () => {
  it('maps known contract templates to friendly copy', () => {
    const m = resolveTemplate('booking.confirmed.patient');
    expect(m.title).toBe('Booking confirmed');
    expect(m.tone).toBe('success');
  });
  it('falls back to a prettified title for unknown templates', () => {
    expect(resolveTemplate('weird.thing').title).toBe('Weird thing');
    expect(resolveTemplate('').title).toBe('Notification');
  });
});

describe('formatPayloadBody', () => {
  it('returns null for empty or non-object payloads', () => {
    expect(formatPayloadBody({})).toBeNull();
    expect(formatPayloadBody(null)).toBeNull();
    expect(formatPayloadBody([1, 2])).toBeNull();
  });
  it('renders text and money defensively', () => {
    expect(formatPayloadBody({ message: 'Hello' })).toBe('Hello');
    expect(formatPayloadBody({ amountPaise: 99900 })).toBe('₹999');
    const mixed = formatPayloadBody({ doctorName: 'Dr. Rao', message: 'Hi' }) ?? '';
    expect(mixed).toContain('Dr. Rao');
    expect(mixed).toContain('Hi');
  });
});
