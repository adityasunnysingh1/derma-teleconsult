import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { DoctorRegisterInput } from '@derma/contracts';
import { AuditService } from '../audit/audit.service';
import { AuthService } from '../auth/auth.service';
import { PrismaService } from '../prisma/prisma.service';

export type DoctorWithUser = Prisma.DoctorProfileGetPayload<{
  include: { user: true; documents: true };
}>;

export function toDoctorDto(d: DoctorWithUser) {
  return {
    id: d.userId,
    name: d.name,
    qualifications: d.qualifications,
    specialization: d.specialization,
    experienceYears: d.experienceYears,
    languages: d.languages,
    registrationNumber: d.registrationNumber,
    registrationCouncil: d.registrationCouncil,
    bio: d.bio,
    verificationStatus: d.verificationStatus,
    verificationNote: d.verificationNote,
    verifiedAt: d.verifiedAt?.toISOString() ?? null,
    isAccepting: d.isAccepting,
    accountStatus: d.user.status,
    documents: d.documents.map((doc) => ({
      id: doc.id,
      kind: doc.kind,
      fileName: doc.fileName,
      mimeType: doc.mimeType,
      sizeBytes: doc.sizeBytes,
      storageKey: doc.storageKey,
    })),
    createdAt: d.createdAt.toISOString(),
  };
}

@Injectable()
export class DoctorsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly auth: AuthService,
  ) {}

  async register(input: DoctorRegisterInput, ip?: string) {
    const phone = await this.auth.verifyRegistrationToken(input.registrationToken);

    const existing = await this.prisma.user.findUnique({
      where: { phone },
      include: { patientProfile: true, doctorProfile: { include: { user: true, documents: true } } },
    });
    if (existing) {
      if (existing.role !== 'DOCTOR' || !existing.doctorProfile) {
        throw new ConflictException({
          code: 'ROLE_CONFLICT',
          message: 'This phone is already registered with a different role',
        });
      }
      const login = await this.auth.loginViaOtp(existing, ip);
      return { ...login, doctor: toDoctorDto(existing.doctorProfile) };
    }

    const regTaken = await this.prisma.doctorProfile.findUnique({
      where: { registrationNumber: input.registrationNumber },
    });
    if (regTaken) {
      throw new ConflictException({
        code: 'REGISTRATION_NUMBER_EXISTS',
        message: 'This medical registration number is already registered',
      });
    }

    try {
      const { user, doctor } = await this.prisma.$transaction(async (tx) => {
        const created = await tx.user.create({
          data: {
            phone,
            role: 'DOCTOR',
            doctorProfile: {
              create: {
                name: input.name,
                qualifications: input.qualifications,
                specialization: input.specialization,
                experienceYears: input.experienceYears,
                languages: input.languages,
                registrationNumber: input.registrationNumber,
                registrationCouncil: input.registrationCouncil,
                bio: input.bio ?? null,
                documents: {
                  create: input.documents.map((doc) => ({
                    kind: doc.kind,
                    fileName: doc.fileName,
                    mimeType: doc.mimeType,
                    sizeBytes: doc.sizeBytes,
                  })),
                },
              },
            },
          },
          include: { patientProfile: true },
        });
        const profile = await tx.doctorProfile.findUniqueOrThrow({
          where: { userId: created.id },
          include: { user: true, documents: true },
        });
        await this.audit.log(
          {
            actorId: created.id,
            actorRole: 'DOCTOR',
            action: 'doctor.registered',
            resourceType: 'doctor',
            resourceId: created.id,
            subjectUserId: created.id,
            ip,
          },
          tx,
        );
        return { user: created, doctor: profile };
      });
      const login = await this.auth.issueLogin(user, ip);
      return { ...login, isNewUser: true as const, doctor: toDoctorDto(doctor) };
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw new ConflictException({
          code: 'REGISTRATION_CONFLICT',
          message: 'Phone or registration number already registered',
        });
      }
      throw e;
    }
  }

  async me(userId: string) {
    return toDoctorDto(await this.getOrThrow(userId));
  }

  // BR-01: only an APPROVED dermatologist with an ACTIVE account can accept consultations.
  async assertCanPractice(userId: string): Promise<void> {
    const d = await this.prisma.doctorProfile.findUnique({
      where: { userId },
      include: { user: true },
    });
    if (!d) throw new NotFoundException({ code: 'DOCTOR_NOT_FOUND', message: 'Doctor profile not found' });
    if (d.verificationStatus !== 'APPROVED') {
      throw new ForbiddenException({
        code: 'DOCTOR_NOT_VERIFIED',
        message: 'Only approved dermatologists can accept consultations (BR-01)',
      });
    }
    if (d.user.status !== 'ACTIVE') {
      throw new ForbiddenException({ code: 'DOCTOR_SUSPENDED', message: 'Account is suspended' });
    }
  }

  async setAccepting(userId: string, accepting: boolean, ip?: string) {
    if (accepting) await this.assertCanPractice(userId);
    const d = await this.prisma.doctorProfile.update({
      where: { userId },
      data: { isAccepting: accepting },
      include: { user: true, documents: true },
    });
    await this.audit.log({
      actorId: userId,
      actorRole: 'DOCTOR',
      action: 'doctor.accepting_changed',
      resourceType: 'doctor',
      resourceId: userId,
      subjectUserId: userId,
      ip,
      metadata: { accepting },
    });
    return toDoctorDto(d);
  }

  async resubmit(userId: string, ip?: string) {
    const d = await this.getOrThrow(userId);
    if (d.verificationStatus !== 'REJECTED') {
      throw new ConflictException({
        code: 'INVALID_STATUS',
        message: 'Only rejected applications can be resubmitted',
      });
    }
    const updated = await this.prisma.doctorProfile.update({
      where: { userId },
      data: { verificationStatus: 'PENDING' },
      include: { user: true, documents: true },
    });
    await this.audit.log({
      actorId: userId,
      actorRole: 'DOCTOR',
      action: 'doctor.resubmitted',
      resourceType: 'doctor',
      resourceId: userId,
      subjectUserId: userId,
      ip,
    });
    return toDoctorDto(updated);
  }

  private async getOrThrow(userId: string): Promise<DoctorWithUser> {
    const d = await this.prisma.doctorProfile.findUnique({
      where: { userId },
      include: { user: true, documents: true },
    });
    if (!d) throw new NotFoundException({ code: 'DOCTOR_NOT_FOUND', message: 'Doctor profile not found' });
    return d;
  }
}