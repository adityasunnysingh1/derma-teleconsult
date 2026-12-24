import { describe, expect, it } from 'vitest';
import { availableActions, canAssess, canPrescribe, concernLabel, formatAnswers, statusLabel } from './doctor-format';

describe('statusLabel', () => {
  it('maps known statuses', () => {
    expect(statusLabel('BOOKED')).toBe('New');
    expect(statusLabel('IN_PROGRESS')).toBe('In progress');
    expect(statusLabel('NO_SHOW')).toBe('No-show');
  });
  it('passes through unknown', () => {
    expect(statusLabel('WEIRD')).toBe('WEIRD');
  });
});

describe('availableActions', () => {
  it('BOOKED -> accept + cancel', () => {
    const acts = availableActions('BOOKED');
    expect(acts.map((a) => a.action)).toEqual(['accept', 'cancel']);
  });
  it('ACCEPTED -> schedule + start + cancel', () => {
    const acts = availableActions('ACCEPTED');
    expect(acts.map((a) => a.action)).toContain('schedule');
    expect(acts.map((a) => a.action)).toContain('start');
    expect(acts.map((a) => a.action)).toContain('cancel');
  });
  it('IN_PROGRESS -> complete + cancel', () => {
    const acts = availableActions('IN_PROGRESS');
    expect(acts.map((a) => a.action)).toEqual(['complete', 'cancel']);
  });
  it('COMPLETED -> none', () => {
    expect(availableActions('COMPLETED')).toHaveLength(0);
  });
  it('SCHEDULED -> start + noShow + cancel', () => {
    const acts = availableActions('SCHEDULED');
    expect(acts.map((a) => a.action)).toContain('noShow');
  });
});

describe('canAssess / canPrescribe', () => {
  it('assess from ACCEPTED onward', () => {
    expect(canAssess('BOOKED')).toBe(false);
    expect(canAssess('ACCEPTED')).toBe(true);
    expect(canAssess('IN_PROGRESS')).toBe(true);
    expect(canAssess('COMPLETED')).toBe(true);
  });
  it('prescribe only from IN_PROGRESS or COMPLETED', () => {
    expect(canPrescribe('ACCEPTED')).toBe(false);
    expect(canPrescribe('IN_PROGRESS')).toBe(true);
    expect(canPrescribe('COMPLETED')).toBe(true);
  });
});

describe('concernLabel', () => {
  it('prettifies', () => {
    expect(concernLabel('MOLE_SPOT')).toBe('Mole Spot');
    expect(concernLabel('ACNE')).toBe('Acne');
  });
});

describe('formatAnswers', () => {
  it('returns null for non-objects', () => {
    expect(formatAnswers(null)).toBeNull();
    expect(formatAnswers([1])).toBeNull();
    expect(formatAnswers('hi')).toBeNull();
  });
  it('summarizes key-value pairs', () => {
    const r = formatAnswers({ durationDays: 14, itching: true, severity: 7 }) ?? '';
    expect(r).toContain('Duration Days: 14');
    expect(r).toContain('Itching: Yes');
    expect(r).toContain('Severity: 7');
  });
  it('skips falsy values', () => {
    expect(formatAnswers({ a: '', b: false, c: null })).toBeNull();
  });
});
