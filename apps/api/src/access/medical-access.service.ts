import { ForbiddenException, Injectable } from '@nestjs/common';
import type { AuthUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Single choke point for clinical-record authorization (BR-02, BR-07, FR-40).
 * Deny by default. P4 extends the DOCTOR branch with the consultation link check;
 * admins intentionally never get clinical detail (minimum-necessary access).
 */
@Injectable()
export class MedicalAccessService {
  constructor(private readonly prisma: PrismaService) {}

  async assertCanReadPatientRecord(actor: AuthUser, patientId: string): Promise<void> {
    if (actor.role === 'PATIENT' && actor.id === patientId) return;

    // DOCTOR: requires an active consultation with this patient (wired in P4).
    // ADMIN/SUPPORT: operational access only, never clinical records.
    void this.prisma;
    throw new ForbiddenException({
      code: 'MEDICAL_ACCESS_DENIED',
      message: 'Not authorized to access this patient record (BR-02)',
    });
  }
}