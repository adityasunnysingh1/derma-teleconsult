import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { PatientProfileUpdateInput } from '@derma/contracts';
import { AuditService } from '../audit/audit.service';
import { utcDateOnly } from '../common/time';
import { PrismaService } from '../prisma/prisma.service';

export type PatientWithUser = Prisma.PatientProfileGetPayload<{ include: { user: true } }>;

export function toPatientDto(p: PatientWithUser) {
  return {
    id: p.userId,
    name: p.name,
    dob: p.dob.toISOString().slice(0, 10),
    gender: p.gender,
    preferredLanguage: p.preferredLanguage,
    phone: p.user.phone,
    email: p.user.email,
    photoKey: p.photoKey,
    allergies: p.allergies,
    medications: p.medications,
    dermatologicalHistory: p.dermatologicalHistory,
    medicalHistory: p.medicalHistory,
    updatedAt: p.updatedAt.toISOString(),
  };
}

@Injectable()
export class PatientsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async me(userId: string, ip?: string) {
    const p = await this.getOrThrow(userId);
    // NFR-08: patient-record access is audited, including self-reads.
    await this.audit.log({
      actorId: userId,
      actorRole: 'PATIENT',
      action: 'patient.profile_read',
      resourceType: 'patient',
      resourceId: userId,
      subjectUserId: userId,
      ip,
    });
    return toPatientDto(p);
  }

  async update(userId: string, input: PatientProfileUpdateInput, ip?: string) {
    await this.getOrThrow(userId);
    const { email, dob, ...rest } = input;
    await this.prisma.$transaction(async (tx) => {
      if (email !== undefined) {
        await tx.user.update({ where: { id: userId }, data: { email } });
      }
      await tx.patientProfile.update({
        where: { userId },
        data: { ...rest, dob: dob === undefined ? undefined : utcDateOnly(dob) },
      });
      await this.audit.log(
        {
          actorId: userId,
          actorRole: 'PATIENT',
          action: 'patient.profile_updated',
          resourceType: 'patient',
          resourceId: userId,
          subjectUserId: userId,
          ip,
          metadata: { fields: Object.keys(input) },
        },
        tx,
      );
    });
    return toPatientDto(await this.getOrThrow(userId));
  }

  private async getOrThrow(userId: string): Promise<PatientWithUser> {
    const p = await this.prisma.patientProfile.findUnique({ where: { userId }, include: { user: true } });
    if (!p) throw new NotFoundException({ code: 'PATIENT_NOT_FOUND', message: 'Patient profile not found' });
    return p;
  }
}