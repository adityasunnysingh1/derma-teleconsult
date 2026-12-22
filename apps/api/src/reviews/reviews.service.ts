import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { REVIEW_TEMPLATES } from '@derma/contracts';
import type { CreateReviewInput, ReviewListQuery } from '@derma/contracts';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';

type ReviewRow = Prisma.ReviewGetPayload<Record<string, never>>;

// BR-07: the PUBLIC list never exposes patient identity - only rating, comment and timestamp.
function toPublic(r: ReviewRow) {
  return { id: r.id, rating: r.rating, comment: r.comment, createdAt: r.createdAt.toISOString() };
}
// The owning patient (and only they) sees which consultation a review belongs to.
function toOwner(r: ReviewRow) {
  return { ...toPublic(r), consultationId: r.consultationId, doctorId: r.doctorId };
}

@Injectable()
export class ReviewsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  /** FR-27: one review per consultation, by the owning patient, only after COMPLETED. */
  async create(actor: AuthUser, consultationId: string, input: CreateReviewInput, ip?: string) {
    const cons = await this.prisma.consultation.findUnique({
      where: { id: consultationId },
      include: { appointment: true, review: true },
    });
    if (!cons) throw new NotFoundException({ code: 'CONSULTATION_NOT_FOUND', message: 'Consultation not found' });
    if (cons.patientId !== actor.id) {
      throw new ForbiddenException({ code: 'NOT_YOUR_CONSULTATION', message: 'Only the patient of this consultation may review it' });
    }
    if (cons.appointment.status !== 'COMPLETED') {
      throw new ConflictException({ code: 'NOT_COMPLETED', message: 'You can review only after the consultation is completed' });
    }
    if (cons.review) {
      throw new ConflictException({ code: 'ALREADY_REVIEWED', message: 'This consultation has already been reviewed' });
    }
    const created = await this.prisma.review.create({
      data: { consultationId, patientId: actor.id, doctorId: cons.doctorId, rating: input.rating, comment: input.comment ?? null },
    });
    await this.audit.log({
      actorId: actor.id, actorRole: 'PATIENT', action: 'review.created', resourceType: 'review',
      resourceId: created.id, subjectUserId: cons.doctorId, ip, metadata: { consultationId, rating: input.rating },
    });
    await this.notifications.dispatch(cons.doctorId, 'PUSH', REVIEW_TEMPLATES.REVIEW_RECEIVED_DOCTOR, { reviewId: created.id, rating: input.rating });
    return toOwner(created);
  }

  /** Participant-only read of the single review for a consultation. */
  async forConsultation(actor: AuthUser, consultationId: string) {
    const cons = await this.prisma.consultation.findUnique({ where: { id: consultationId }, include: { review: true } });
    if (!cons) throw new NotFoundException({ code: 'CONSULTATION_NOT_FOUND', message: 'Consultation not found' });
    if (actor.id !== cons.patientId && actor.id !== cons.doctorId) {
      throw new ForbiddenException({ code: 'NOT_A_PARTICIPANT', message: 'Only the patient and treating doctor may read this review' });
    }
    return { review: cons.review ? (actor.id === cons.patientId ? toOwner(cons.review) : toPublic(cons.review)) : null };
  }

  /** FR-28/29: public aggregate + paginated comments for an APPROVED, ACTIVE doctor. */
  async forDoctor(doctorId: string, query: ReviewListQuery) {
    const doc = await this.prisma.doctorProfile.findUnique({
      where: { userId: doctorId },
      select: { userId: true, verificationStatus: true, user: { select: { status: true } } },
    });
    if (!doc || doc.verificationStatus !== 'APPROVED' || doc.user.status !== 'ACTIVE') {
      throw new NotFoundException({ code: 'DOCTOR_NOT_FOUND', message: 'Doctor not found' });
    }
    const where: Prisma.ReviewWhereInput = { doctorId };
    const [agg, total, rows] = await this.prisma.$transaction([
      this.prisma.review.aggregate({ where, _avg: { rating: true }, _count: { _all: true } }),
      this.prisma.review.count({ where }),
      this.prisma.review.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
    ]);
    return {
      doctorId,
      ratingAvg: agg._avg.rating === null ? null : Math.round(agg._avg.rating * 100) / 100,
      ratingCount: agg._count._all,
      items: rows.map(toPublic),
      total, page: query.page, pageSize: query.pageSize,
    };
  }

  /** The caller's own reviews (never another patient's). */
  async mine(actor: AuthUser, query: ReviewListQuery) {
    const where: Prisma.ReviewWhereInput = { patientId: actor.id };
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.review.count({ where }),
      this.prisma.review.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
    ]);
    return { items: rows.map(toOwner), total, page: query.page, pageSize: query.pageSize };
  }
}