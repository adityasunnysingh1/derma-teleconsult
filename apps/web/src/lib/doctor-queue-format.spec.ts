import { describe, expect, it } from 'vitest';
import type { DoctorQueueItem } from './doctor-queue-api';
import {
  doctorQueueActionLabel,
  doctorQueueCaseHref,
  filterDoctorQueueByScope,
  groupDoctorQueue,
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
