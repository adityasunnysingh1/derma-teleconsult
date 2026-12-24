import { describe, expect, it } from 'vitest';
import type { AdminDoctorDto } from './admin-api';
import {
  adminPageInfo,
  canApproveOrReject,
  canReactivate,
  canReview,
  canSuspend,
  doctorSummary,
  verificationLabel,
} from './admin-format';

function doc(overrides: Partial<AdminDoctorDto> = {}): AdminDoctorDto {
  return {
    id: 'd1',
    name: 'Dr Test',
    specialization: 'Dermatology',
    qualifications: 'MBBS',
    experienceYears: 5,
    verificationStatus: 'PENDING',
    verificationNote: null,
    isAccepting: false,
    accountStatus: 'ACTIVE',
    documents: [],
    ...overrides,
  };
}

describe('verificationLabel', () => {
  it('maps statuses', () => {
    expect(verificationLabel('PENDING')).toBe('Pending');
    expect(verificationLabel('UNDER_REVIEW')).toBe('Under review');
    expect(verificationLabel('APPROVED')).toBe('Approved');
    expect(verificationLabel('REJECTED')).toBe('Rejected');
  });
});

describe('state-machine guards', () => {
  it('review only from PENDING', () => {
    expect(canReview('PENDING')).toBe(true);
    expect(canReview('UNDER_REVIEW')).toBe(false);
  });
  it('approve/reject only from UNDER_REVIEW', () => {
    expect(canApproveOrReject('UNDER_REVIEW')).toBe(true);
    expect(canApproveOrReject('PENDING')).toBe(false);
    expect(canApproveOrReject('APPROVED')).toBe(false);
  });
  it('suspend/reactivate by account status', () => {
    expect(canSuspend('ACTIVE')).toBe(true);
    expect(canSuspend('SUSPENDED')).toBe(false);
    expect(canReactivate('SUSPENDED')).toBe(true);
    expect(canReactivate('ACTIVE')).toBe(false);
  });
});

describe('adminPageInfo', () => {
  it('handles empty', () => {
    const i = adminPageInfo(0, 1, 20);
    expect(i.totalPages).toBe(1);
    expect(i.start).toBe(0);
    expect(i.end).toBe(0);
  });
  it('computes ranges', () => {
    const i = adminPageInfo(25, 2, 20);
    expect(i.totalPages).toBe(2);
    expect(i.canPrev).toBe(true);
    expect(i.canNext).toBe(false);
    expect(i.start).toBe(21);
    expect(i.end).toBe(25);
  });
});

describe('doctorSummary', () => {
  it('includes name, specialization, docs', () => {
    const s = doctorSummary(doc({ documents: [{ id: 'x', kind: 'DEGREE', fileName: 'f', mimeType: 'application/pdf', sizeBytes: 1 }] }));
    expect(s).toContain('Dr Test');
    expect(s).toContain('Dermatology');
    expect(s).toContain('1 doc(s)');
  });
});