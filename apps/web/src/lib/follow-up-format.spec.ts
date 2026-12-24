import { describe, expect, it } from 'vitest';
import type { FollowUpItem } from './care-api';
import {
  followUpPageInfo,
  followUpStatusLabel,
  groupFollowUps,
  isTerminalFollowUpStatus,
  followUpCounterpartLabel,
  followUpCounterpartName,
} from './follow-up-format';

function item(overrides: Partial<FollowUpItem> = {}): FollowUpItem {
  return {
    id: 'fu-1',
    code: 'FU-123',
    doctorId: 'doc-1',
    patientId: 'pat-1',
    consultationType: 'FOLLOW_UP',
    status: 'SCHEDULED',
    startsAt: '2026-12-24T10:00:00.000Z',
    endsAt: '2026-12-24T10:30:00.000Z',
    followUpOfId: null,
    reminderSentAt: null,
    doctorName: 'Dr Test',
    specialization: 'Dermatology',
    patientName: 'Test Patient',
    ...overrides,
  };
}

describe('followUpStatusLabel', () => {
  it('maps known statuses', () => {
    expect(followUpStatusLabel('SCHEDULED')).toBe('Scheduled');
    expect(followUpStatusLabel('IN_PROGRESS')).toBe('In progress');
    expect(followUpStatusLabel('NO_SHOW')).toBe('No-show');
  });

  it('passes through unknown', () => {
    expect(followUpStatusLabel('WEIRD')).toBe('WEIRD');
  });
});

describe('isTerminalFollowUpStatus', () => {
  it('marks terminal states', () => {
    expect(isTerminalFollowUpStatus('COMPLETED')).toBe(true);
    expect(isTerminalFollowUpStatus('CANCELLED')).toBe(true);
    expect(isTerminalFollowUpStatus('NO_SHOW')).toBe(true);
    expect(isTerminalFollowUpStatus('EXPIRED')).toBe(true);
  });

  it('does not mark active states', () => {
    expect(isTerminalFollowUpStatus('SCHEDULED')).toBe(false);
    expect(isTerminalFollowUpStatus('IN_PROGRESS')).toBe(false);
  });
});

describe('groupFollowUps', () => {
  it('splits upcoming and past deterministically', () => {
    const now = '2026-12-24T09:00:00.000Z';

    const groups = groupFollowUps([
      item({ id: 'past-time', startsAt: '2026-12-24T08:00:00.000Z' }),
      item({ id: 'terminal', status: 'COMPLETED', startsAt: '2026-12-25T08:00:00.000Z' }),
      item({ id: 'up-2', startsAt: '2026-12-25T10:00:00.000Z' }),
      item({ id: 'up-1', startsAt: '2026-12-25T09:00:00.000Z' }),
    ], now);

    expect(groups.upcoming.map((i) => i.id)).toEqual(['up-1', 'up-2']);
    expect(groups.past.map((i) => i.id)).toEqual(['terminal', 'past-time']);
  });
});

describe('followUpPageInfo', () => {
  it('handles empty results', () => {
    const info = followUpPageInfo(0, 1, 20);
    expect(info.totalPages).toBe(1);
    expect(info.canPrev).toBe(false);
    expect(info.canNext).toBe(false);
    expect(info.start).toBe(0);
    expect(info.end).toBe(0);
  });

  it('calculates first page range', () => {
    const info = followUpPageInfo(25, 1, 20);
    expect(info.totalPages).toBe(2);
    expect(info.canPrev).toBe(false);
    expect(info.canNext).toBe(true);
    expect(info.start).toBe(1);
    expect(info.end).toBe(20);
  });

  it('calculates last page range', () => {
    const info = followUpPageInfo(25, 2, 20);
    expect(info.totalPages).toBe(2);
    expect(info.canPrev).toBe(true);
    expect(info.canNext).toBe(false);
    expect(info.start).toBe(21);
    expect(info.end).toBe(25);
  });

  it('clamps out-of-range pages', () => {
    const info = followUpPageInfo(25, 99, 20);
    expect(info.totalPages).toBe(2);
    expect(info.canPrev).toBe(true);
    expect(info.canNext).toBe(false);
    expect(info.start).toBe(21);
    expect(info.end).toBe(25);
  });
});
describe('followUpCounterpartName', () => {
  it('shows the patient name to doctors', () => {
    expect(followUpCounterpartName(item({ patientName: 'Jane Doe' }), 'DOCTOR')).toBe('Jane Doe');
  });

  it('falls back when patient name is missing', () => {
    expect(followUpCounterpartName(item({ patientName: null }), 'DOCTOR')).toBe('Patient');
  });

  it('shows the doctor name to patients', () => {
    expect(followUpCounterpartName(item({ doctorName: 'Dr Rao' }), 'PATIENT')).toBe('Dr Rao');
  });

  it('falls back when doctor name is missing', () => {
    expect(followUpCounterpartName(item({ doctorName: '' }), 'PATIENT')).toBe('Doctor');
  });
});

describe('followUpCounterpartLabel', () => {
  it('labels the counterpart for each viewer role', () => {
    expect(followUpCounterpartLabel('DOCTOR')).toBe('Patient');
    expect(followUpCounterpartLabel('PATIENT')).toBe('Doctor');
  });
});
