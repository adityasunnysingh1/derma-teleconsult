import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, AppointmentStatus } from '@prisma/client';
import { CONSULTATION_TEMPLATES } from '@derma/contracts';
import type {
  CancelInput,
  RecordAssessmentInput,
  DoctorQueueQuery,
  DoctorQueueActionValue
} from '@derma/contracts';
import { MedicalAccessService } from '../access/medical-access.service';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';

const CLINICAL_ACTIVE = ['BOOKED', 'ACCEPTED', 'SCHEDULED', 'IN_PROGRESS', 'COMPLETED'];
type Appt = Prisma.AppointmentGetPayload<Record<string, never>>;
type Cons = Prisma.ConsultationGetPayload<Record<string, never>>;

@Injectable()
export class ConsultationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly access: MedicalAccessService,
    private readonly notifications: NotificationsService,
  ) {}

  private async loadAppt(id: string): Promise<Appt> {
    const a = await this.prisma.appointment.findUnique({ where: { id } });
    if (!a) throw new NotFoundException({ code: 'APPOINTMENT_NOT_FOUND', message: 'Appointment not found' });
    return a;
  }

  private assertTreatingDoctor(actor: AuthUser, appt: Appt) {
    if (actor.role !== 'DOCTOR' || appt.doctorId !== actor.id) {
      throw new ForbiddenException({ code: 'NOT_TREATING_DOCTOR', message: 'Only the treating doctor may act on this consultation' });
    }
  }

  private toDto(c: Cons) {
    return {
      id: c.id, appointmentId: c.appointmentId, doctorId: c.doctorId, patientId: c.patientId, type: c.type,
      assessmentText: c.assessmentText, diagnosis: c.diagnosis, severity: c.severity,
      treatmentRecommendation: c.treatmentRecommendation, advice: c.advice,
      recommendInPerson: c.recommendInPerson, inPersonReason: c.inPersonReason,
      startedAt: c.startedAt?.toISOString() ?? null, completedAt: c.completedAt?.toISOString() ?? null,
    };
  }

  private async view(appointmentId: string) {
    const a = await this.prisma.appointment.findUnique({ where: { id: appointmentId } });
    const c = await this.prisma.consultation.findUnique({ where: { appointmentId } });
    return {
      appointment: a ? { id: a.id, status: a.status, code: a.appointmentCode, startsAt: a.startsAt.toISOString(), endsAt: a.endsAt.toISOString() } : null,
      consultation: c ? this.toDto(c) : null,
    };
  }

  /** Lazy clinical container. Refuses pre-payment (BR-04). Idempotent via appointmentId @unique. */
  async ensureConsultation(appointmentId: string) {
    const appt = await this.loadAppt(appointmentId);
    if (!CLINICAL_ACTIVE.includes(appt.status)) {
      throw new ConflictException({ code: 'NOT_BOOKED', message: 'Consultation unavailable before payment is confirmed (BR-04)' });
    }
    return this.prisma.consultation.upsert({
      where: { appointmentId },
      create: { appointmentId, doctorId: appt.doctorId, patientId: appt.patientId, assessmentId: appt.assessmentId, type: appt.consultationType },
      update: {},
    });
  }

  async accept(actor: AuthUser, appointmentId: string, ip?: string) {
    const appt = await this.loadAppt(appointmentId);
    this.assertTreatingDoctor(actor, appt);
    const r = await this.prisma.appointment.updateMany({ where: { id: appointmentId, status: 'BOOKED' }, data: { status: 'ACCEPTED' } });
    if (r.count === 0) throw new ConflictException({ code: 'INVALID_TRANSITION', message: 'Cannot accept from ' + appt.status });
    await this.ensureConsultation(appointmentId);
    await this.audit.log({ actorId: actor.id, actorRole: 'DOCTOR', action: 'consultation.accepted', resourceType: 'consultation', resourceId: appointmentId, subjectUserId: appt.patientId, ip });
    await this.notifications.dispatch(appt.patientId, 'PUSH', CONSULTATION_TEMPLATES.CONSULTATION_ACCEPTED_PATIENT, { appointmentId });
    return this.view(appointmentId);
  }

  async schedule(actor: AuthUser, appointmentId: string, ip?: string) {
    const appt = await this.loadAppt(appointmentId);
    this.assertTreatingDoctor(actor, appt);
    const r = await this.prisma.appointment.updateMany({ where: { id: appointmentId, status: 'ACCEPTED' }, data: { status: 'SCHEDULED' } });
    if (r.count === 0) throw new ConflictException({ code: 'INVALID_TRANSITION', message: 'Cannot schedule from ' + appt.status });
    await this.audit.log({ actorId: actor.id, actorRole: 'DOCTOR', action: 'consultation.scheduled', resourceType: 'consultation', resourceId: appointmentId, subjectUserId: appt.patientId, ip });
    return this.view(appointmentId);
  }

  async start(actor: AuthUser, appointmentId: string, ip?: string) {
    const appt = await this.loadAppt(appointmentId);
    this.assertTreatingDoctor(actor, appt);
    await this.ensureConsultation(appointmentId);
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      const r = await tx.appointment.updateMany({ where: { id: appointmentId, status: { in: ['ACCEPTED', 'SCHEDULED'] } }, data: { status: 'IN_PROGRESS' } });
      if (r.count === 0) throw new ConflictException({ code: 'INVALID_TRANSITION', message: 'Cannot start from ' + appt.status });
      await tx.consultation.update({ where: { appointmentId }, data: { startedAt: now } });
      await this.audit.log({ actorId: actor.id, actorRole: 'DOCTOR', action: 'consultation.started', resourceType: 'consultation', resourceId: appointmentId, subjectUserId: appt.patientId, ip }, tx);
    });
    await this.notifications.dispatch(appt.patientId, 'PUSH', CONSULTATION_TEMPLATES.CONSULTATION_STARTED_PATIENT, { appointmentId });
    return this.view(appointmentId);
  }

  async complete(actor: AuthUser, appointmentId: string, ip?: string) {
    const appt = await this.loadAppt(appointmentId);
    this.assertTreatingDoctor(actor, appt);
    await this.ensureConsultation(appointmentId);
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      const r = await tx.appointment.updateMany({ where: { id: appointmentId, status: 'IN_PROGRESS' }, data: { status: 'COMPLETED' } });
      if (r.count === 0) throw new ConflictException({ code: 'INVALID_TRANSITION', message: 'Cannot complete from ' + appt.status });
      await tx.consultation.update({ where: { appointmentId }, data: { completedAt: now } });
      await this.audit.log({ actorId: actor.id, actorRole: 'DOCTOR', action: 'consultation.completed', resourceType: 'consultation', resourceId: appointmentId, subjectUserId: appt.patientId, ip }, tx);
    });
    await this.notifications.dispatch(appt.patientId, 'PUSH', CONSULTATION_TEMPLATES.CONSULTATION_COMPLETED_PATIENT, { appointmentId });
    return this.view(appointmentId);
  }

  async markNoShow(actor: AuthUser, appointmentId: string, ip?: string) {
    const appt = await this.loadAppt(appointmentId);
    this.assertTreatingDoctor(actor, appt);
    const r = await this.prisma.appointment.updateMany({ where: { id: appointmentId, status: 'SCHEDULED' }, data: { status: 'NO_SHOW' } });
    if (r.count === 0) throw new ConflictException({ code: 'INVALID_TRANSITION', message: 'Cannot mark no-show from ' + appt.status });
    await this.audit.log({ actorId: actor.id, actorRole: 'DOCTOR', action: 'consultation.no_show', resourceType: 'consultation', resourceId: appointmentId, subjectUserId: appt.patientId, ip });
    return this.view(appointmentId);
  }

  async cancelByPatient(actor: AuthUser, appointmentId: string, input: CancelInput, ip?: string) {
    const appt = await this.loadAppt(appointmentId);
    if (appt.patientId !== actor.id) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Not your appointment' });
    const r = await this.prisma.appointment.updateMany({ where: { id: appointmentId, status: { in: ['BOOKED', 'ACCEPTED', 'SCHEDULED'] } }, data: { status: 'CANCELLED' } });
    if (r.count === 0) throw new ConflictException({ code: 'INVALID_TRANSITION', message: 'Cannot cancel from ' + appt.status });
    await this.audit.log({ actorId: actor.id, actorRole: 'PATIENT', action: 'consultation.cancelled_by_patient', resourceType: 'consultation', resourceId: appointmentId, subjectUserId: appt.doctorId, ip, metadata: { reason: input.reason ?? null } });
    await this.notifications.dispatch(appt.doctorId, 'PUSH', CONSULTATION_TEMPLATES.CONSULTATION_CANCELLED_DOCTOR, { appointmentId, by: 'patient' });
    return this.view(appointmentId);
  }

  async cancelByDoctor(actor: AuthUser, appointmentId: string, input: CancelInput, ip?: string) {
    const appt = await this.loadAppt(appointmentId);
    this.assertTreatingDoctor(actor, appt);
    const r = await this.prisma.appointment.updateMany({ where: { id: appointmentId, status: { in: ['BOOKED', 'ACCEPTED', 'SCHEDULED', 'IN_PROGRESS'] } }, data: { status: 'CANCELLED' } });
    if (r.count === 0) throw new ConflictException({ code: 'INVALID_TRANSITION', message: 'Cannot cancel from ' + appt.status });
    await this.audit.log({ actorId: actor.id, actorRole: 'DOCTOR', action: 'consultation.cancelled_by_doctor', resourceType: 'consultation', resourceId: appointmentId, subjectUserId: appt.patientId, ip, metadata: { reason: input.reason ?? null } });
    await this.notifications.dispatch(appt.patientId, 'PUSH', CONSULTATION_TEMPLATES.CONSULTATION_CANCELLED_PATIENT, { appointmentId, by: 'doctor' });
    return this.view(appointmentId);
  }

  async recordAssessment(actor: AuthUser, appointmentId: string, input: RecordAssessmentInput, ip?: string) {
    const appt = await this.loadAppt(appointmentId);
    this.assertTreatingDoctor(actor, appt);
    const cons = await this.ensureConsultation(appointmentId);
    const updated = await this.prisma.consultation.update({
      where: { id: cons.id },
      data: {
        assessmentText: input.assessmentText ?? cons.assessmentText,
        diagnosis: input.diagnosis ?? cons.diagnosis,
        severity: input.severity ?? cons.severity,
        treatmentRecommendation: input.treatmentRecommendation ?? cons.treatmentRecommendation,
        advice: input.advice ?? cons.advice,
        recommendInPerson: input.recommendInPerson ?? cons.recommendInPerson,
        inPersonReason: input.inPersonReason ?? cons.inPersonReason,
      },
    });
    await this.audit.log({ actorId: actor.id, actorRole: 'DOCTOR', action: 'consultation.assessment_recorded', resourceType: 'consultation', resourceId: appointmentId, subjectUserId: appt.patientId, ip, metadata: { recommendInPerson: updated.recommendInPerson } });
    if (updated.recommendInPerson) {
      await this.notifications.dispatch(appt.patientId, 'PUSH', CONSULTATION_TEMPLATES.IN_PERSON_RECOMMENDED_PATIENT, { appointmentId, reason: updated.inPersonReason ?? null });
    }
    return this.view(appointmentId);
  }

  /** FR-19 case view, gated by the MedicalAccess choke point (BR-02/BR-07). */
  async caseView(actor: AuthUser, appointmentId: string, ip?: string) {
    const appt = await this.loadAppt(appointmentId);
    await this.access.assertCanReadPatientRecord(actor, appt.patientId);
    const cons = await this.ensureConsultation(appointmentId);
    const [profile, assessment, images, prior] = await Promise.all([
      this.prisma.patientProfile.findUnique({ where: { userId: appt.patientId }, include: { user: true } }),
      appt.assessmentId ? this.prisma.skinAssessment.findUnique({ where: { id: appt.assessmentId } }) : Promise.resolve(null),
      appt.assessmentId ? this.prisma.skinImage.findMany({ where: { assessmentId: appt.assessmentId, status: 'READY' }, orderBy: { createdAt: 'asc' } }) : Promise.resolve([]),
      this.prisma.appointment.findMany({
        where: { patientId: appt.patientId, status: 'COMPLETED', id: { not: appointmentId } },
        take: 20, orderBy: { startsAt: 'desc' },
        include: { doctor: { select: { name: true, specialization: true } }, payments: { select: { status: true }, take: 1 } },
      }),
    ]);
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'patient.case_read', resourceType: 'consultation', resourceId: appointmentId, subjectUserId: appt.patientId, ip });
    return {
      appointment: { id: appt.id, code: appt.appointmentCode, type: appt.consultationType, startsAt: appt.startsAt.toISOString(), endsAt: appt.endsAt.toISOString(), status: appt.status },
      consultation: this.toDto(cons),
      patient: profile ? {
        id: profile.userId, name: profile.name, dob: profile.dob.toISOString().slice(0, 10), gender: profile.gender,
        phone: profile.user.phone, email: profile.user.email, photoKey: profile.photoKey,
        allergies: profile.allergies, medications: profile.medications,
        dermatologicalHistory: profile.dermatologicalHistory, medicalHistory: profile.medicalHistory,
      } : null,
      assessment: assessment ? {
        id: assessment.id, concerns: assessment.concerns, otherConcern: assessment.otherConcern,
        questionnaireVersion: assessment.questionnaireVersion, answers: assessment.answers,
        status: assessment.status, redFlags: assessment.redFlags, submittedAt: assessment.submittedAt?.toISOString() ?? null,
      } : null,
      images: images.map((im) => ({ id: im.id, kind: im.kind, width: im.width, height: im.height, contentUrl: '/api/v1/images/' + im.id + '/content', thumbnailUrl: '/api/v1/images/' + im.id + '/content?variant=thumbnail' })),
      priorConsultations: prior.map((p) => ({ id: p.id, doctorName: p.doctor.name, specialization: p.doctor.specialization, startsAt: p.startsAt.toISOString(), type: p.consultationType, paymentStatus: p.payments[0]?.status ?? null })),
    };
  }

  async doctorQueue(actor: AuthUser, query: DoctorQueueQuery) {
    const now = new Date();
    const OPEN_STATUSES: AppointmentStatus[] = ['BOOKED', 'ACCEPTED', 'SCHEDULED', 'IN_PROGRESS'];

    const where: Prisma.AppointmentWhereInput = {
      doctorId: actor.id,
      status: { in: OPEN_STATUSES },
    };

    if (query.scope === 'active') {
      where.status = 'IN_PROGRESS';
    }
    else if (query.scope === 'upcoming') {
      where.startsAt = { gt: now };
    }
    else if (query.scope === 'today') {
      const range = this.doctorQueueIstDayRangeUtc(now);
      where.startsAt = { gte: range.startUtc, lt: range.endUtc };
    }

    const [rows, total] = await this.prisma.$transaction([
      this.prisma.appointment.findMany({
        where,
        orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
        take: query.limit,
        include: {
          patient: {
            select: {
              id: true,
              phone: true,
              patientProfile: { select: { name: true } },
            },
          },
          assessment: { select: { id: true, status: true } },
          consultation: { select: { id: true, startedAt: true, completedAt: true } },
        },
      }),
      this.prisma.appointment.count({ where }),
    ]);

    const assessmentIds = rows
      .map((r) => r.assessmentId)
      .filter((id): id is string => Boolean(id));

    const imageCounts = assessmentIds.length
      ? await this.prisma.skinImage.groupBy({
          by: ['assessmentId'],
          where: { assessmentId: { in: assessmentIds }, status: 'READY' },
          _count: { _all: true },
        })
      : [];

    const imageCountByAssessment: Record<string, number> = {};

    for (const row of imageCounts) {
      imageCountByAssessment[row.assessmentId] = row._count._all;
    }

    const consultationIds = rows
      .map((r) => r.consultation?.id)
      .filter((id): id is string => Boolean(id));

    const messageAgg = consultationIds.length
      ? await this.prisma.chatMessage.groupBy({
          by: ['consultationId'],
          where: { consultationId: { in: consultationIds } },
          _count: { _all: true },
          _max: { createdAt: true },
        })
      : [];

    const messageStatsByConsultation: Record<string, { count: number; lastAt: Date | null }> = {};

    for (const row of messageAgg) {
      messageStatsByConsultation[row.consultationId] = {
        count: row._count._all,
        lastAt: row._max.createdAt ?? null,
      };
    }

    const today = this.doctorQueueIstDateStr(now);

    const items = rows.map((r) => {
      const consultationId = r.consultation?.id ?? null;
      const isActive =
        r.status === 'IN_PROGRESS' ||
        (Boolean(r.consultation?.startedAt) && !r.consultation?.completedAt);

      let action: DoctorQueueActionValue;

      if (isActive && consultationId) {
        action = 'OPEN_CASE';
      }
      else if (!consultationId && r.status === 'BOOKED') {
        action = 'ACCEPT_CASE';
      }
      else if (consultationId && r.status === 'ACCEPTED') {
        action = 'SCHEDULE_CASE';
      }
      else if (consultationId && r.status === 'SCHEDULED') {
        action = 'START_CONSULTATION';
      }
      else {
        action = 'VIEW_SCHEDULE';
      }

      return {
        appointmentId: r.id,
        consultationId,
        patientId: r.patientId,
        patientName: r.patient?.patientProfile?.name ?? null,
        patientPhone: r.patient?.phone ?? '',
        consultationType: r.consultationType,
        status: r.status,
        startsAt: r.startsAt.toISOString(),
        endsAt: r.endsAt.toISOString(),
        holdExpiresAt: r.holdExpiresAt?.toISOString() ?? null,
        appointmentCode: r.appointmentCode ?? null,
        assessmentId: r.assessmentId ?? null,
        intakeSubmitted: r.assessment?.status === 'SUBMITTED',
        imageCount: r.assessmentId ? (imageCountByAssessment[r.assessmentId] ?? 0) : 0,
        messageCount: consultationId ? (messageStatsByConsultation[consultationId]?.count ?? 0) : 0,
        lastMessageAt: consultationId ? (messageStatsByConsultation[consultationId]?.lastAt?.toISOString() ?? null) : null,
        isToday: this.doctorQueueIstDateStr(r.startsAt) === today,
        isActive,
        action,
      };
    });

    return { items, total, scope: query.scope, now: now.toISOString() };
  }

  private doctorQueueIstDateStr(value: Date): string {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(value);
  }

  private doctorQueueIstDayRangeUtc(value: Date): { startUtc: Date; endUtc: Date } {
    const date = this.doctorQueueIstDateStr(value);

    return {
      startUtc: new Date(`${date}T00:00:00+05:30`),
      endUtc: new Date(`${date}T23:59:59.999+05:30`),
    };
  }
}
