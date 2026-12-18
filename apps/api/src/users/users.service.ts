import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { PublicUser, RegisterProfileInput } from '@derma/contracts';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';

export type UserWithProfile = Prisma.UserGetPayload<{ include: { patientProfile: true } }>;

export function toPublicUser(user: UserWithProfile): PublicUser {
  return {
    id: user.id,
    phone: user.phone,
    email: user.email,
    role: user.role,
    name: user.patientProfile?.name ?? null,
    dob: user.patientProfile ? user.patientProfile.dob.toISOString().slice(0, 10) : null,
    gender: user.patientProfile?.gender ?? null,
    preferredLanguage: user.patientProfile?.preferredLanguage ?? null,
  };
}

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  findByPhone(phone: string) {
    return this.prisma.user.findUnique({ where: { phone }, include: { patientProfile: true } });
  }

  findById(id: string) {
    return this.prisma.user.findUnique({ where: { id }, include: { patientProfile: true } });
  }

  async createPatient(phone: string, profile: RegisterProfileInput, ip?: string): Promise<UserWithProfile> {
    return this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          phone,
          email: profile.email ?? null,
          role: 'PATIENT',
          patientProfile: {
            create: {
              name: profile.name,
              dob: new Date(`${profile.dob}T00:00:00.000Z`),
              gender: profile.gender,
              preferredLanguage: profile.preferredLanguage,
            },
          },
        },
        include: { patientProfile: true },
      });
      await this.audit.log(
        {
          actorId: user.id,
          actorRole: user.role,
          action: 'auth.register',
          resourceType: 'user',
          resourceId: user.id,
          subjectUserId: user.id,
          ip,
        },
        tx,
      );
      return user;
    });
  }
}