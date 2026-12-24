import { describe, expect, it } from 'vitest';
import { deepLinkHref, deepLinkLabel, resolveDeepLink } from './deep-link';

describe('resolveDeepLink', () => {
  it('prefers consultationId (chat) over prescriptionId and appointmentId', () => {
    expect(resolveDeepLink({ consultationId: ' c1 ', prescriptionId: 'p1', appointmentId: 'a1' })).toEqual({ kind: 'chat', id: 'c1' });
  });
  it('maps prescriptionId to the rx route', () => {
    expect(resolveDeepLink({ prescriptionId: 'p1', appointmentId: 'a1' })).toEqual({ kind: 'rx', id: 'p1' });
  });
  it('maps appointmentId (no consultationId/prescriptionId) to the case route', () => {
    expect(resolveDeepLink({ appointmentId: ' a2 ', patientId: 'x' })).toEqual({ kind: 'case', id: 'a2' });
  });
  it('returns null when no recognized key is a non-empty string', () => {
    expect(resolveDeepLink({})).toBeNull();
    expect(resolveDeepLink({ consultationId: '' })).toBeNull();
    expect(resolveDeepLink({ appointmentId: 42 })).toBeNull();
    expect(resolveDeepLink(null)).toBeNull();
    expect(resolveDeepLink([1])).toBeNull();
  });
});

describe('href + label', () => {
  it('builds encoded hrefs for all three kinds', () => {
    expect(deepLinkHref({ kind: 'chat', id: 'c/1' })).toBe('/chat?c=c%2F1');
    expect(deepLinkHref({ kind: 'rx', id: 'p 2' })).toBe('/rx?p=p%202');
    expect(deepLinkHref({ kind: 'case', id: 'a-3' })).toBe('/case?a=a-3');
  });
  it('labels each kind', () => {
    expect(deepLinkLabel({ kind: 'chat', id: 'c' })).toContain('chat');
    expect(deepLinkLabel({ kind: 'rx', id: 'p' })).toContain('prescription');
    expect(deepLinkLabel({ kind: 'case', id: 'a' })).toContain('case');
  });
});
