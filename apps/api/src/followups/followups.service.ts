import { ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { FOLLOW_UP_TEMPLATES, REMINDER_BATCH_MAX, REMINDER_WINDOW_HOURS } from '@derma/contracts';
import type { FollowUpListQuery } from '@derma/contracts';
import { AppointmentsService } from '../appointments/appointments.service';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';

const ACTIVE = ['HELD', 'BOOKED', 'ACCEPTED', 'SCHEDULED', 'IN_PROGRESS'];
const REMINDABLE = ['BOOKED', 'ACCEPTED', 'SCHEDULED'];

type Appt = Prisma.AppointmentGetPayload<Record<string, never>>;

function toDto(a: Appt) {
  return {
    id: a.id, code: a.appointmentCode, doctorId: a.doctorId, patientId: a.patientId,
    consultationType: a.consultationType, status: a.status,
    startsAt: a.startsAt.toISOString(), endsAt: a.endsAt.toISOString(),
    followUpOfId: a.followUpOfId, reminderSentAt: a.reminderSentAt?.toISOString() ?? null,
  };
}

@Injectable()
export class FollowUpsService {
  private readonly logger = new Logger(FollowUpsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly appointments: AppointmentsService,
  ) {}

  /**
   * FR-24: book a follow-up to a COMPLETED consultation with the same doctor.
   * Slot validation, BR-01 practice gate, FOLLOW_UP fee lookup and BR-06 overlap protection
   * are all inherited from AppointmentsService.hold -> reserve; nothing is re-implemented here.
   */
  async book(actor: AuthUser, priorConsultationId: string, startsAt: string, ip?: string) {
    const prior = await this.prisma.consultation.findUnique({
      where: { id: priorConsultationId },
      include: { appointment: true },
    });
    if (!prior) throw new NotFoundException({ code: 'CONSULTATION_NOT_FOUND', message: 'Consultation not found' });
    if (prior.patientId !== actor.id) {
      throw new ForbiddenException({ code: 'NOT_YOUR_CONSULTATION', message: 'Only the patient of this consultation may book its follow-up' });
    }
    if (prior.appointment.status !== 'COMPLETED') {
      throw new ConflictException({ code: 'NOT_COMPLETED', message: 'A follow-up can be booked only after the consultation is completed' });
    }
    const existing = await this.prisma.appointment.findFirst({
      where: { followUpOfId: prior.appointmentId, status: { in: ACTIVE as never[] } },
      select: { id: true },
    });
    if (existing) {
      throw new ConflictException({ code: 'FOLLOW_UP_ALREADY_BOOKED', message: 'An active follow-up already exists for this consultation' });
    }

    // Throws SLOT_UNAVAILABLE / SLOT_TAKEN / FEE_NOT_CONFIGURED / HOLD_LIMIT as appropriate.
    const appt = await this.appointments.hold(
      actor.id,
      { doctorId: prior.doctorId, startsAt, consultationType: 'FOLLOW_UP' },
      ip,
    );
    const linked = await this.prisma.appointment.update({
      where: { id: appt.id },
      data: { followUpOfId: prior.appointmentId },
    });
    await this.audit.log({
      actorId: actor.id, actorRole: 'PATIENT', action: 'followup.booked', resourceType: 'appointment',
      resourceId: linked.id, subjectUserId: prior.doctorId, ip,
      metadata: { priorConsultationId, priorAppointmentId: prior.appointmentId },
    });
    await this.notifications.dispatch(prior.doctorId, 'PUSH', FOLLOW_UP_TEMPLATES.BOOKED_DOCTOR, {
      appointmentId: linked.id, priorConsultationId, startsAt: linked.startsAt.toISOString(),
    });
    return toDto(linked);
  }

  /** Role-scoped list of follow-up appointments (patient sees own, doctor sees their own). */
  async mine(actor: AuthUser, query: FollowUpListQuery) {
    if (actor.role !== 'PATIENT' && actor.role !== 'DOCTOR') {
      throw new ForbiddenException({ code: 'FORBIDDEN_ROLE', message: 'Follow-ups are visible to patients and doctors only' });
    }
    const where: Prisma.AppointmentWhereInput = {
      followUpOfId: { not: null },
      ...(actor.role === 'DOCTOR' ? { doctorId: actor.id } : { patientId: actor.id }),
    };
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.appointment.count({ where }),
      this.prisma.appointment.findMany({
        where, orderBy: { startsAt: 'desc' }, skip: (query.page - 1) * query.pageSize, take: query.pageSize,
        include: { doctor: { select: { name: true, specialization: true } } },
      }),
    ]);
    const names = new Map<string, string>();
    if (actor.role === 'DOCTOR' && rows.length > 0) {
      const ids = [...new Set(rows.map((r) => r.patientId))];
      const profiles = await this.prisma.patientProfile.findMany({ where: { userId: { in: ids } }, select: { userId: true, name: true } });
      for (const p of profiles) names.set(p.userId, p.name);
    }
    return {
      items: rows.map((r) => ({
        ...toDto(r), doctorName: r.doctor.name, specialization: r.doctor.specialization,
        patientName: names.get(r.patientId) ?? null,
      })),
      total, page: query.page, pageSize: query.pageSize,
    };
  }

  /**
   * FR-25: remind both parties about consultations starting inside the window.
   * Idempotent via a conditional update on reminderSentAt IS NULL, so repeated calls
   * (or two concurrent cron ticks) never double-notify. A scheduler must call this.
   */
  async dispatchReminders(actor: AuthUser, ip?: string) {
    if (actor.role !== 'ADMIN') {
      throw new ForbiddenException({ code: 'FORBIDDEN_ROLE', message: 'Reminder dispatch is admin/cron only' });
    }
    const now = new Date();
    const until = new Date(now.getTime() + REMINDER_WINDOW_HOURS * 3600_000);
    const due = await this.prisma.appointment.findMany({
      where: { status: { in: REMINDABLE as never[] }, startsAt: { gt: now, lte: until }, reminderSentAt: null },
      orderBy: { startsAt: 'asc' }, take: REMINDER_BATCH_MAX,
    });
    let sent = 0;
    for (const a of due) {
      const claim = await this.prisma.appointment.updateMany({
        where: { id: a.id, reminderSentAt: null },
        data: { reminderSentAt: now },
      });
      if (claim.count === 0) continue; // lost the race to another tick
      const isFu = a.followUpOfId !== null;
      const payload = { appointmentId: a.id, code: a.appointmentCode, startsAt: a.startsAt.toISOString(), isFollowUp: isFu };
      await this.notifications.dispatch(a.patientId, 'PUSH', isFu ? FOLLOW_UP_TEMPLATES.FOLLOW_UP_REMINDER_PATIENT : FOLLOW_UP_TEMPLATES.REMINDER_PATIENT, payload);
      await this.notifications.dispatch(a.doctorId, 'PUSH', isFu ? FOLLOW_UP_TEMPLATES.FOLLOW_UP_REMINDER_DOCTOR : FOLLOW_UP_TEMPLATES.REMINDER_DOCTOR, payload);
      await this.audit.log({
        actorId: actor.id, actorRole: 'ADMIN', action: 'consultation.reminder_sent', resourceType: 'appointment',
        resourceId: a.id, subjectUserId: a.patientId, ip, metadata: { isFollowUp: isFu, startsAt: a.startsAt.toISOString() },
      });
      sent++;
    }
    this.logger.log(`reminder dispatch scanned=${due.length} sent=${sent}`);
    return { scanned: due.length, sent, windowHours: REMINDER_WINDOW_HOURS };
  }
}