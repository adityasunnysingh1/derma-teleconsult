import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CONSULTATION_TEMPLATES } from '@derma/contracts';
import type { CreatePrescriptionInput } from '@derma/contracts';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { ConsultationsService } from '../consultations/consultations.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';

type Rx = Prisma.PrescriptionGetPayload<{ include: { medicines: true } }>;

function toDto(p: Rx) {
  return {
    id: p.id, consultationId: p.consultationId, doctorId: p.doctorId, patientId: p.patientId,
    date: p.date.toISOString(), assessmentSummary: p.assessmentSummary, instructions: p.instructions,
    followUpNote: p.followUpNote, followUpAt: p.followUpAt?.toISOString() ?? null,
    medicines: p.medicines.map((m) => ({ id: m.id, name: m.name, dosage: m.dosage, frequency: m.frequency, duration: m.duration, instructions: m.instructions })),
    downloadUrl: '/api/v1/prescriptions/' + p.id,
  };
}

@Injectable()
export class PrescriptionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly consultations: ConsultationsService,
  ) {}

  /** FR-22 + BR-03: bound to the consultation AND the treating doctor. Append-only at the DB. */
  async create(actor: AuthUser, appointmentId: string, input: CreatePrescriptionInput, ip?: string) {
    const appt = await this.prisma.appointment.findUnique({ where: { id: appointmentId } });
    if (!appt) throw new NotFoundException({ code: 'APPOINTMENT_NOT_FOUND', message: 'Appointment not found' });
    if (actor.role !== 'DOCTOR' || appt.doctorId !== actor.id) {
      throw new ForbiddenException({ code: 'NOT_TREATING_DOCTOR', message: 'Only the treating doctor may prescribe (BR-03)' });
    }
    const cons = await this.consultations.ensureConsultation(appointmentId);
    const created = await this.prisma.prescription.create({
      data: {
        consultationId: cons.id, doctorId: actor.id, patientId: appt.patientId,
        assessmentSummary: input.assessmentSummary ?? null, instructions: input.instructions ?? null,
        followUpNote: input.followUpNote ?? null, followUpAt: input.followUpAt ? new Date(input.followUpAt) : null,
        medicines: { create: input.medicines.map((m) => ({ name: m.name, dosage: m.dosage, frequency: m.frequency, duration: m.duration ?? null, instructions: m.instructions ?? null })) },
      },
      include: { medicines: true },
    });
    await this.audit.log({ actorId: actor.id, actorRole: 'DOCTOR', action: 'prescription.created', resourceType: 'prescription', resourceId: created.id, subjectUserId: appt.patientId, ip, metadata: { consultationId: cons.id, medicineCount: input.medicines.length } });
    await this.notifications.dispatch(appt.patientId, 'PUSH', CONSULTATION_TEMPLATES.PRESCRIPTION_READY_PATIENT, { prescriptionId: created.id, appointmentId });
    return toDto(created);
  }

  /** FR-23: patient owner OR treating doctor only. */
  async view(actor: AuthUser, prescriptionId: string, ip?: string) {
    const p = await this.prisma.prescription.findUnique({ where: { id: prescriptionId }, include: { medicines: true } });
    if (!p) throw new NotFoundException({ code: 'PRESCRIPTION_NOT_FOUND', message: 'Prescription not found' });
    const isOwner = p.patientId === actor.id;
    const isTreating = actor.role === 'DOCTOR' && p.doctorId === actor.id;
    if (!isOwner && !isTreating) throw new ForbiddenException({ code: 'PRESCRIPTION_ACCESS_DENIED', message: 'Not authorized to view this prescription' });
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'prescription.read', resourceType: 'prescription', resourceId: p.id, subjectUserId: p.patientId, ip });
    return toDto(p);
  }

  async listForConsultation(actor: AuthUser, appointmentId: string) {
    const appt = await this.prisma.appointment.findUnique({ where: { id: appointmentId } });
    if (!appt) throw new NotFoundException({ code: 'APPOINTMENT_NOT_FOUND', message: 'Appointment not found' });
    if (actor.role !== 'DOCTOR' || appt.doctorId !== actor.id) {
      throw new ForbiddenException({ code: 'NOT_TREATING_DOCTOR', message: 'Only the treating doctor may list prescriptions' });
    }
    const cons = await this.prisma.consultation.findUnique({ where: { appointmentId } });
    if (!cons) return { items: [] };
    const rows = await this.prisma.prescription.findMany({ where: { consultationId: cons.id }, include: { medicines: true }, orderBy: { date: 'desc' } });
    return { items: rows.map(toDto) };
  }
}