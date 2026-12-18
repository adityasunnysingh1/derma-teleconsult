import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { ConsultationModeValue, HoldInput } from '@derma/contracts';
import { AuditService } from '../audit/audit.service';
import { AvailabilityService } from '../availability/availability.service';
import { istDateStr } from '../common/time';
import { DoctorsService } from '../doctors/doctors.service';
import { PrismaService } from '../prisma/prisma.service';

const HOLD_TTL_MINUTES = 10;
const MAX_ACTIVE_HOLDS_PER_PATIENT = 2;
const MAX_RESERVE_ATTEMPTS = 5;

export interface ReserveInput {
  doctorId: string;
  patientId: string;
  startsAt: Date;
  endsAt: Date;
  consultationType: ConsultationModeValue;
}

@Injectable()
export class AppointmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly doctors: DoctorsService,
    private readonly availability: AvailabilityService,
  ) {}

  async expireStaleHolds(): Promise<number> {
    const res = await this.prisma.appointment.updateMany({
      where: { status: 'HELD', holdExpiresAt: { lt: new Date() } },
      data: { status: 'EXPIRED' },
    });
    return res.count;
  }

  // Exclusion violations surface as PG 23P01 (often wrapped as UnknownRequestError),
  // unique as 23505/P2002, and Prisma may report P2004. Map all to SLOT_TAKEN.
  private isSlotConflict(e: unknown): boolean {
    if (e instanceof Prisma.PrismaClientKnownRequestError && (e.code === 'P2002' || e.code === 'P2004')) {
      return true;
    }
    const msg = e instanceof Error ? e.message : String(e);
    return msg.includes('23P01') || msg.includes('appointments_no_overlap') || msg.includes('23505');
  }

  // Deadlocks (40P01) and pool timeouts (P2024) are transient under contention.
  private isRetryable(e: unknown): boolean {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2024') return true;
    const msg = e instanceof Error ? e.message : String(e);
    return msg.includes('40P01') || msg.includes('deadlock');
  }

  // BR-06 core. A per-(doctor,slot) advisory transaction lock serializes contending
  // inserts (no GiST deadlocks); the exclusion constraint remains the final guarantee.
  async reserve(input: ReserveInput, ip?: string) {
    if (input.endsAt.getTime() <= input.startsAt.getTime()) {
      throw new BadRequestException({ code: 'BAD_RANGE', message: 'endsAt must be after startsAt' });
    }
    await this.doctors.assertCanPractice(input.doctorId);
    const fee = await this.prisma.doctorFee.findUnique({
      where: { doctorId_mode: { doctorId: input.doctorId, mode: input.consultationType } },
    });
    if (!fee) {
      throw new ConflictException({ code: 'FEE_NOT_CONFIGURED', message: 'Doctor has not configured this consultation fee' });
    }
    await this.expireStaleHolds();

    const lockKey = input.startsAt.toISOString();
    for (let attempt = 0; attempt < MAX_RESERVE_ATTEMPTS; attempt++) {
      try {
        return await this.prisma.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${input.doctorId}), hashtext(${lockKey}))`;
          const appt = await tx.appointment.create({
            data: {
              doctorId: input.doctorId,
              patientId: input.patientId,
              consultationType: input.consultationType,
              startsAt: input.startsAt,
              endsAt: input.endsAt,
              status: 'HELD',
              holdExpiresAt: new Date(Date.now() + HOLD_TTL_MINUTES * 60_000),
            },
          });
          await this.audit.log(
            {
              actorId: input.patientId,
              actorRole: 'PATIENT',
              action: 'appointment.held',
              resourceType: 'appointment',
              resourceId: appt.id,
              subjectUserId: input.doctorId,
              ip,
              metadata: { startsAt: input.startsAt.toISOString(), consultationType: input.consultationType },
            },
            tx,
          );
          return appt;
        });
      } catch (e) {
        if (this.isSlotConflict(e)) {
          throw new ConflictException({ code: 'SLOT_TAKEN', message: 'This slot is no longer available (BR-06)' });
        }
        if (this.isRetryable(e) && attempt < MAX_RESERVE_ATTEMPTS - 1) {
          await new Promise((r) => setTimeout(r, 20 * (attempt + 1) + Math.random() * 20));
          continue;
        }
        throw e;
      }
    }
    throw new ConflictException({ code: 'SLOT_TAKEN', message: 'Slot contention; please retry' });
  }

  async hold(patientId: string, input: HoldInput, ip?: string) {
    const active = await this.prisma.appointment.count({
      where: { patientId, status: 'HELD', holdExpiresAt: { gt: new Date() } },
    });
    if (active >= MAX_ACTIVE_HOLDS_PER_PATIENT) {
      throw new ConflictException({ code: 'HOLD_LIMIT', message: 'Too many active holds' });
    }
    const startsAt = new Date(input.startsAt);
    const date = istDateStr(startsAt);
    const slots = await this.availability.getSlots(input.doctorId, { date });
    const day = slots.days.find((d) => d.date === date);
    const slot = day?.slots.find((s) => s.startsAt === startsAt.toISOString() && s.available);
    if (!slot) {
      throw new ConflictException({ code: 'SLOT_UNAVAILABLE', message: 'Requested slot is not available' });
    }
    return this.reserve(
      {
        doctorId: input.doctorId,
        patientId,
        startsAt,
        endsAt: new Date(slot.endsAt),
        consultationType: input.consultationType,
      },
      ip,
    );
  }

  async release(appointmentId: string, patientId: string, ip?: string) {
    const appt = await this.prisma.appointment.findUnique({ where: { id: appointmentId } });
    if (!appt) throw new NotFoundException({ code: 'APPOINTMENT_NOT_FOUND', message: 'Appointment not found' });
    if (appt.patientId !== patientId) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Not your appointment' });
    }
    if (appt.status !== 'HELD') {
      throw new ConflictException({ code: 'NOT_HELD', message: 'Only held appointments can be released' });
    }
    const updated = await this.prisma.appointment.update({
      where: { id: appointmentId },
      data: { status: 'CANCELLED' },
    });
    await this.audit.log({
      actorId: patientId,
      actorRole: 'PATIENT',
      action: 'appointment.released',
      resourceType: 'appointment',
      resourceId: appointmentId,
      subjectUserId: appt.doctorId,
      ip,
    });
    return updated;
  }
}