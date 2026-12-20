import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { DiscoveryQuery, DoctorProfileEditInput } from '@derma/contracts';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';

type Doc = Prisma.DoctorProfileGetPayload<{ include: { fees: true } }>;

// BR-07 whitelist: only public-facing fields leave this service. registrationNumber,
// verificationNote, verifiedById, documents and earnings are NEVER serialized here.
function toDto(d: Doc) {
  return {
    id: d.userId,
    name: d.name,
    specialization: d.specialization,
    qualifications: d.qualifications,
    experienceYears: d.experienceYears,
    languages: d.languages,
    gender: d.gender,
    bio: d.bio,
    isAccepting: d.isAccepting,
    fees: d.fees.map((f) => ({ mode: f.mode, amountPaise: f.amountPaise })),
  };
}

@Injectable()
export class DiscoveryService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  private buildWhere(q: DiscoveryQuery): Prisma.DoctorProfileWhereInput {
    // Approved + active only (BR-01 / suspension exclusion). Mirrors the legacy catalog gate.
    const where: Prisma.DoctorProfileWhereInput = {
      verificationStatus: 'APPROVED',
      user: { status: 'ACTIVE' },
    };
    if (q.q) {
      const t = q.q;
      where.OR = [
        { name: { contains: t, mode: 'insensitive' } },
        { specialization: { contains: t, mode: 'insensitive' } },
        { qualifications: { contains: t, mode: 'insensitive' } },
        { bio: { contains: t, mode: 'insensitive' } },
      ];
    }
    if (q.specialization) where.specialization = { contains: q.specialization, mode: 'insensitive' };
    if (q.language) where.languages = { has: q.language };
    if (q.gender) where.gender = q.gender;
    if (q.experienceMin != null) where.experienceYears = { gte: q.experienceMin };
    if (q.isAccepting != null) where.isAccepting = q.isAccepting;
    // mode + maxFee pushed into the DB (the legacy catalog filtered mode in JS after take:100).
    if (q.mode && q.maxFeePaise != null) where.fees = { some: { mode: q.mode, amountPaise: { lte: q.maxFeePaise } } };
    else if (q.mode) where.fees = { some: { mode: q.mode } };
    else if (q.maxFeePaise != null) where.fees = { some: { amountPaise: { lte: q.maxFeePaise } } };
    return where;
  }

  private orderBy(sort: DiscoveryQuery['sort']): Prisma.DoctorProfileOrderByWithRelationInput[] {
    if (sort === 'name') return [{ name: 'asc' }];
    if (sort === 'newest') return [{ createdAt: 'desc' }];
    return [{ experienceYears: 'desc' }, { name: 'asc' }];
  }

  async search(q: DiscoveryQuery) {
    const where = this.buildWhere(q);
    const skip = (q.page - 1) * q.pageSize;
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.doctorProfile.count({ where }),
      this.prisma.doctorProfile.findMany({ where, include: { fees: true }, orderBy: this.orderBy(q.sort), skip, take: q.pageSize }),
    ]);
    return { items: rows.map(toDto), total, page: q.page, pageSize: q.pageSize, totalPages: Math.max(1, Math.ceil(total / q.pageSize)) };
  }

  /** FR-10: self-service edit of the doctor's OWN public profile. No id param -> no cross-doctor vector. */
  async updateMe(actor: AuthUser, input: DoctorProfileEditInput, ip?: string) {
    const exists = await this.prisma.doctorProfile.findUnique({ where: { userId: actor.id }, select: { userId: true } });
    if (!exists) throw new NotFoundException({ code: 'DOCTOR_PROFILE_NOT_FOUND', message: 'No doctor profile for this account' });
    const data: Prisma.DoctorProfileUpdateInput = {};
    const changed: string[] = [];
    if (input.bio !== undefined) { data.bio = input.bio; changed.push('bio'); }
    if (input.languages !== undefined) { data.languages = input.languages; changed.push('languages'); }
    if (input.gender !== undefined) { data.gender = input.gender; changed.push('gender'); }
    if (changed.length === 0) throw new BadRequestException({ code: 'NO_FIELDS', message: 'Nothing to update' });
    const updated = await this.prisma.doctorProfile.update({ where: { userId: actor.id }, data, include: { fees: true } });
    await this.audit.log({ actorId: actor.id, actorRole: 'DOCTOR', action: 'doctor.profile_updated', resourceType: 'doctor_profile', resourceId: actor.id, subjectUserId: actor.id, ip, metadata: { fields: changed } });
    return toDto(updated);
  }
}