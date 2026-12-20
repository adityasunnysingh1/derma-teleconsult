import { ForbiddenException, Injectable } from '@nestjs/common';
import type { AuthUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Single choke point for clinical-record authorization (BR-02, BR-07, FR-40). Deny by default.
 * DOCTOR is unlocked only when an ACTIVE appointment links doctor to patient. HELD is excluded
 * (BR-04: no clinical access before server-confirmed payment); COMPLETED is retained so the same
 * doctor can serve a recommended follow-up (FR-24). ADMIN/SUPPORT never get clinical detail.
 * A doctor with no appointment still falls through to 403, preserving existing BR-02 tests.
 */
@Injectable()
export class MedicalAccessService {
  constructor(private readonly prisma: PrismaService) {}

  async assertCanReadPatientRecord(actor: AuthUser, patientId: string): Promise<void> {
    if (actor.role === 'PATIENT' && actor.id === patientId) return;

    if (actor.role === 'DOCTOR') {
      const link = await this.prisma.appointment.findFirst({
        where: {
          doctorId: actor.id,
          patientId,
          status: { in: ['BOOKED', 'ACCEPTED', 'SCHEDULED', 'IN_PROGRESS', 'COMPLETED'] },
        },
        select: { id: true },
      });
      if (link) return;
    }

    throw new ForbiddenException({
      code: 'MEDICAL_ACCESS_DENIED',
      message: 'Not authorized to access this patient record (BR-02)',
    });
  }
}