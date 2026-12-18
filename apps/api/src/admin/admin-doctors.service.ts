import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { VerificationStatus } from '@prisma/client';
import type { AdminDoctorListQuery } from '@derma/contracts';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { toDoctorDto } from '../doctors/doctors.service';
import { PrismaService } from '../prisma/prisma.service';

// FR-33 verification state machine. Invalid transitions are impossible.
const TRANSITIONS: Record<VerificationStatus, VerificationStatus[]> = {
  PENDING: ['UNDER_REVIEW'],
  UNDER_REVIEW: ['APPROVED', 'REJECTED'],
  REJECTED: ['PENDING'], // doctor resubmits after fixing issues
  APPROVED: [],
};

@Injectable()
export class AdminDoctorsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(query: AdminDoctorListQuery) {
    const where = query.status ? { verificationStatus: query.status } : {};
    const [items, total] = await this.prisma.$transaction([
      this.prisma.doctorProfile.findMany({
        where,
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        orderBy: { createdAt: 'desc' },
        include: { user: true, documents: true },
      }),
      this.prisma.doctorProfile.count({ where }),
    ]);
    return { items: items.map(toDoctorDto), total, page: query.page, pageSize: query.pageSize };
  }

  async get(id: string) {
    const d = await this.prisma.doctorProfile.findUnique({
      where: { userId: id },
      include: { user: true, documents: true },
    });
    if (!d) throw new NotFoundException({ code: 'DOCTOR_NOT_FOUND', message: 'Doctor not found' });
    return toDoctorDto(d);
  }

  async transition(id: string, to: VerificationStatus, admin: AuthUser, ip?: string, note?: string) {
    const d = await this.prisma.doctorProfile.findUnique({ where: { userId: id } });
    if (!d) throw new NotFoundException({ code: 'DOCTOR_NOT_FOUND', message: 'Doctor not found' });
    if (!TRANSITIONS[d.verificationStatus].includes(to)) {
      throw new ConflictException({
        code: 'INVALID_STATUS_TRANSITION',
        message: `Cannot move from ${d.verificationStatus} to ${to}`,
        from: d.verificationStatus,
        to,
      });
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.doctorProfile.update({
        where: { userId: id },
        data: {
          verificationStatus: to,
          verificationNote: to === 'REJECTED' ? (note ?? null) : to === 'APPROVED' ? null : undefined,
          verifiedAt: to === 'APPROVED' ? new Date() : undefined,
          verifiedById: to === 'APPROVED' ? admin.id : undefined,
          isAccepting: to === 'REJECTED' ? false : undefined,
        },
      });
      // NFR-08: doctor approvals are explicitly auditable, atomically with the change.
      await this.audit.log(
        {
          actorId: admin.id,
          actorRole: 'ADMIN',
          action: `doctor.${to.toLowerCase()}`,
          resourceType: 'doctor',
          resourceId: id,
          subjectUserId: id,
          ip,
          metadata: note ? { note } : undefined,
        },
        tx,
      );
    });
    return this.get(id);
  }

  async setAccountStatus(id: string, status: 'ACTIVE' | 'SUSPENDED', admin: AuthUser, ip?: string) {
    const user = await this.prisma.user.findUnique({ where: { id }, include: { doctorProfile: true } });
    if (!user || !user.doctorProfile) {
      throw new NotFoundException({ code: 'DOCTOR_NOT_FOUND', message: 'Doctor not found' });
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id }, data: { status } });
      if (status === 'SUSPENDED') {
        await tx.doctorProfile.update({ where: { userId: id }, data: { isAccepting: false } });
      }
      await this.audit.log(
        {
          actorId: admin.id,
          actorRole: 'ADMIN',
          action: status === 'SUSPENDED' ? 'doctor.suspended' : 'doctor.reactivated',
          resourceType: 'doctor',
          resourceId: id,
          subjectUserId: id,
          ip,
        },
        tx,
      );
    });
    return this.get(id);
  }
}