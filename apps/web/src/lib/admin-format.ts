import type { AdminDoctorDto, VerificationStatus } from './admin-api';

export interface AdminPageInfo {
  totalPages: number;
  canPrev: boolean;
  canNext: boolean;
  start: number;
  end: number;
}

export function verificationLabel(status: VerificationStatus): string {
  switch (status) {
    case 'PENDING': return 'Pending';
    case 'UNDER_REVIEW': return 'Under review';
    case 'APPROVED': return 'Approved';
    case 'REJECTED': return 'Rejected';
    default: return status;
  }
}

export function canReview(status: VerificationStatus): boolean {
  return status === 'PENDING';
}

export function canApproveOrReject(status: VerificationStatus): boolean {
  return status === 'UNDER_REVIEW';
}

export function canSuspend(accountStatus: string): boolean {
  return accountStatus === 'ACTIVE';
}

export function canReactivate(accountStatus: string): boolean {
  return accountStatus === 'SUSPENDED';
}

export function adminPageInfo(total: number, page: number, pageSize: number): AdminPageInfo {
  const size = Math.max(1, pageSize);
  const totalPages = total <= 0 ? 1 : Math.max(1, Math.ceil(total / size));
  const safePage = Math.min(Math.max(1, page), totalPages);
  return {
    totalPages,
    canPrev: safePage > 1,
    canNext: safePage < totalPages,
    start: total <= 0 ? 0 : (safePage - 1) * size + 1,
    end: Math.min(total, safePage * size),
  };
}

export function doctorSummary(d: AdminDoctorDto): string {
  return `${d.name} \u00b7 ${d.specialization} \u00b7 ${d.experienceYears} yrs \u00b7 ${d.documents.length} doc(s)`;
}