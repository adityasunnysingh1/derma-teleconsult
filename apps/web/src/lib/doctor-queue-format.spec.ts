import { describe, expect, it } from 'vitest';
import type { DoctorQueueItem } from './doctor-queue-api';
import {
  doctorQueueActionLabel,
  doctorQueueCaseHref,
  filterDoctorQueueByScope,
  groupDoctorQueue,
  summarizeDoctorQueue,
} from './doctor-queue-format';

function item(overrides: Partial<DoctorQueueItem> = {}): DoctorQueueItem {
  return {
    appointmentId: 'appt-1',
    consultationId: 'cons-1',
    patientId: 'patient-1',
    patientName: 'Test Patient',
    patientPhone: '+919999999999',
    consultationType: 'CHAT',
    status: 'BOOKED',
    startsAt: '2026-12-24T10:00:00.000Z',
    endsAt: '2026-12-24T10:30:00.000Z',
    holdExpiresAt: null,
    appointmentCode: 'ABC123',
    assessmentId: null,
    intakeSubmitted: false,
    imageCount: 0,
    messageCount: 0,
    lastMessageAt: null,
    isToday: false,
    isActive: false,
    action: 'ACCEPT_CASE',
    ...overrides,
  };
}

describe('doctorQueueActionLabel', () => {
  it('maps every action to a human label', () => {
    expect(doctorQueueActionLabel('OPEN_CASE')).toBe('Open case');
    expect(doctorQueueActionLabel('ACCEPT_CASE')).toBe('Accept case');
    expect(doctorQueueActionLabel('SCHEDULE_CASE')).toBe('Schedule case');
    expect(doctorQueueActionLabel('START_CONSULTATION')).toBe('Start consultation');
    expect(doctorQueueActionLabel('VIEW_SCHEDULE')).toBe('View schedule');
  });
});

describe('doctorQueueCaseHref', () => {
  it('links to the case workspace keyed by appointment id', () => {
    expect(doctorQueueCaseHref(item())).toBe('/case?a=appt-1');
  });
  it('encodes the appointment id', () => {
    expect(doctorQueueCaseHref(item({ appointmentId: 'a b/c' }))).toBe('/case?a=' + encodeURIComponent('a b/c'));
  });
});

describe('groupDoctorQueue', () => {
  it('buckets active, today and upcoming deterministically', () => {
    const now = '2026-12-24T09:00:00.000Z';
    const groups = groupDoctorQueue([
      item({ appointmentId: 'up-2', startsAt: '2026-12-25T10:00:00.000Z' }),
      item({ appointmentId: 'act-1', status: 'IN_PROGRESS', isActive: true, startsAt: '2026-12-24T08:00:00.000Z' }),
      item({ appointmentId: 'tod-1', isToday: true, startsAt: '2026-12-24T11:00:00.000Z' }),
      item({ appointmentId: 'up-1', startsAt: '2026-12-25T09:00:00.000Z' }),
    ], now);
    expect(groups.active.map((i) => i.appointmentId)).toEqual(['act-1']);
    expect(groups.today.map((i) => i.appointmentId)).toEqual(['tod-1']);
    expect(groups.upcoming.map((i) => i.appointmentId)).toEqual(['up-1', 'up-2']);
  });
});

describe('filterDoctorQueueByScope', () => {
  it('filters by scope', () => {
    const items = [
      item({ appointmentId: 'active', status: 'IN_PROGRESS', isActive: true }),
      item({ appointmentId: 'today', isToday: true }),
      item({ appointmentId: 'future', startsAt: '2027-01-01T10:00:00.000Z' }),
    ];
    expect(filterDoctorQueueByScope(items, 'active').map((i) => i.appointmentId)).toEqual(['active']);
    expect(filterDoctorQueueByScope(items, 'today').map((i) => i.appointmentId)).toEqual(['today']);
    expect(filterDoctorQueueByScope(items, 'all')).toHaveLength(3);
  });
});

describe('summarizeDoctorQueue', () => {
  it('bucket counts agree with groupDoctorQueue lengths', () => {
    const now = '2026-12-24T09:00:00.000Z';
    const items = [
      item({ appointmentId: 'act', status: 'IN_PROGRESS', isActive: true, startsAt: '2026-12-24T08:00:00.000Z' }),
      item({ appointmentId: 'tod', isToday: true, startsAt: '2026-12-24T11:00:00.000Z' }),
      item({ appointmentId: 'up1', startsAt: '2026-12-25T09:00:00.000Z' }),
      item({ appointmentId: 'up2', startsAt: '2026-12-25T10:00:00.000Z' }),
    ];
    const g = groupDoctorQueue(items, now);
    const s = summarizeDoctorQueue(items, now);
    expect(s.active).toBe(g.active.length);
    expect(s.today).toBe(g.today.length);
    expect(s.upcoming).toBe(g.upcoming.length);
    expect(s.openTotal).toBe(items.length);
  });

  it('counts actionable states independently of bucketing', () => {
    const items = [
      item({ appointmentId: 'a', action: 'ACCEPT_CASE' }),
      item({ appointmentId: 'b', action: 'SCHEDULE_CASE' }),
      item({ appointmentId: 'c', action: 'START_CONSULTATION' }),
      item({ appointmentId: 'd', action: 'OPEN_CASE', isActive: true, status: 'IN_PROGRESS' }),
      item({ appointmentId: 'e', action: 'VIEW_SCHEDULE' }),
    ];
    const s = summarizeDoctorQueue(items, '2026-12-24T09:00:00.000Z');
    expect(s.needsAcceptance).toBe(1);
    expect(s.needsScheduling).toBe(1);
    expect(s.readyToStart).toBe(1);
    expect(s.active).toBe(1);
    expect(s.openTotal).toBe(5);
  });

  it('returns zeros for an empty queue', () => {
    const s = summarizeDoctorQueue([], '2026-12-24T09:00:00.000Z');
    expect(s).toEqual({ active: 0, needsAcceptance: 0, needsScheduling: 0, readyToStart: 0, today: 0, upcoming: 0, openTotal: 0 });
  });
});