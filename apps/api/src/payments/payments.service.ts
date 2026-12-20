import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, PaymentMethod } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import { NOTIFICATION_TEMPLATES } from '@derma/contracts';
import type { CreatePaymentOrderInput, RefundPaymentInput } from '@derma/contracts';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { DoctorsService } from '../doctors/doctors.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { PAYMENT_PROVIDER } from './payment-provider.interface';
import type { PaymentProvider } from './payment-provider.interface';

type PaymentRow = Prisma.PaymentGetPayload<Record<string, never>>;

function mapMethod(m: string | undefined): PaymentMethod | undefined {
  if (!m) return undefined;
  const u = m.toUpperCase();
  if (u === 'UPI' || u === 'CARD' || u === 'NETBANKING' || u === 'WALLET') return u as PaymentMethod;
  return 'OTHER';
}

function toDto(p: PaymentRow) {
  return {
    id: p.id,
    appointmentId: p.appointmentId,
    amountPaise: p.amountPaise,
    currency: p.currency,
    status: p.status,
    method: p.method,
    provider: p.provider,
    providerOrderId: p.providerOrderId,
    requiresRefund: p.requiresRefund,
    refundedPaise: p.refundedPaise,
    capturedAt: p.capturedAt?.toISOString() ?? null,
    createdAt: p.createdAt.toISOString(),
  };
}

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly doctors: DoctorsService,
    private readonly notifications: NotificationsService,
    @Inject(PAYMENT_PROVIDER) private readonly provider: PaymentProvider,
  ) {}

  private genCode(): string {
    // Human-readable, collision-resistant enough for MVP; DB unique is the real guarantee.
    return 'DT-' + randomBytes(5).toString('hex').toUpperCase();
  }

  /**
   * FR-12/14: price STRICTLY from DoctorFee for the appointment's consultationType (FR-11).
   * The client never supplies an amount (BR-04/NFR-06). A live PENDING order is returned
   * as-is so retries are idempotent (NFR-12).
   */
  async createOrder(actor: AuthUser, appointmentId: string, input: CreatePaymentOrderInput, ip?: string) {
    const appt = await this.prisma.appointment.findUnique({ where: { id: appointmentId } });
    if (!appt) throw new NotFoundException({ code: 'APPOINTMENT_NOT_FOUND', message: 'Appointment not found' });
    if (appt.patientId !== actor.id) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Not your appointment' });
    }
    if (appt.status !== 'HELD') {
      throw new ConflictException({ code: 'APPOINTMENT_NOT_HOLDABLE', message: 'Appointment is not in a held state' });
    }
    if (!appt.holdExpiresAt || appt.holdExpiresAt.getTime() <= Date.now()) {
      throw new ConflictException({ code: 'HOLD_EXPIRED', message: 'Hold expired; pick a new slot' });
    }
    await this.doctors.assertCanPractice(appt.doctorId);

    const fee = await this.prisma.doctorFee.findUnique({
      where: { doctorId_mode: { doctorId: appt.doctorId, mode: appt.consultationType } },
    });
    if (!fee) {
      throw new ConflictException({ code: 'FEE_NOT_CONFIGURED', message: 'Doctor has not configured this consultation fee' });
    }

    // Idempotent: reuse an existing PENDING order for this appointment.
    const pending = await this.prisma.payment.findFirst({ where: { appointmentId, status: 'PENDING' } });
    if (pending) {
      const code = await this.ensureCode(appt.id);
      return { ...toDto(pending), appointmentCode: code, clientSecret: undefined as string | undefined };
    }

    // Optional FR-06 intake<->consultation link (validated, owned, submitted).
    if (input.assessmentId) {
      const a = await this.prisma.skinAssessment.findUnique({ where: { id: input.assessmentId } });
      if (!a || a.patientId !== actor.id) {
        throw new ForbiddenException({ code: 'ASSESSMENT_FORBIDDEN', message: 'Assessment not owned by caller' });
      }
      if (a.status !== 'SUBMITTED') {
        throw new BadRequestException({ code: 'ASSESSMENT_NOT_SUBMITTED', message: 'Submit the assessment before booking' });
      }
      await this.prisma.appointment.updateMany({
        where: { id: appt.id, assessmentId: null },
        data: { assessmentId: a.id },
      });
    }

    const appointmentCode = await this.ensureCode(appt.id);
    const currency = this.provider.name === 'razorpay' ? 'INR' : 'INR';
    const order = await this.provider.createOrder({
      amountPaise: fee.amountPaise,
      currency,
      receipt: appointmentCode,
      notes: { appointmentId: appt.id, patientId: actor.id, doctorId: appt.doctorId },
    });

    const payment = await this.prisma.payment.create({
      data: {
        appointmentId: appt.id,
        patientId: actor.id,
        amountPaise: fee.amountPaise,
        currency,
        status: 'PENDING',
        method: input.method ? (input.method as PaymentMethod) : undefined,
        provider: this.provider.name,
        providerOrderId: order.orderId,
      },
    });
    await this.audit.log({
      actorId: actor.id, actorRole: 'PATIENT', action: 'payment.order_created',
      resourceType: 'payment', resourceId: payment.id, subjectUserId: actor.id, ip,
      metadata: { appointmentId: appt.id, amountPaise: fee.amountPaise, provider: this.provider.name },
    });
    return { ...toDto(payment), appointmentCode, clientSecret: order.clientSecret };
  }

  private async ensureCode(appointmentId: string): Promise<string> {
    const cur = await this.prisma.appointment.findUnique({ where: { id: appointmentId }, select: { appointmentCode: true } });
    if (cur?.appointmentCode) return cur.appointmentCode;
    // Unique-index-backed retry loop for the astronomically-rare collision.
    for (let i = 0; i < 5; i++) {
      const code = this.genCode();
      const updated = await this.prisma.appointment.updateMany({ where: { id: appointmentId, appointmentCode: null }, data: { appointmentCode: code } });
      if (updated.count === 1) return code;
      const existing = await this.prisma.appointment.findUnique({ where: { id: appointmentId }, select: { appointmentCode: true } });
      if (existing?.appointmentCode) return existing.appointmentCode;
    }
    throw new ConflictException({ code: 'CODE_GEN_FAILED', message: 'Could not assign appointment code' });
  }

  /**
   * BR-04: paid consultation access is granted ONLY after a server-verified webhook flips
   * the payment to SUCCESSFUL and the appointment HELD->BOOKED atomically. Signature is
   * checked over the RAW bytes; replays are no-ops; amount tampering is refused + flagged.
   */
  async handleWebhook(rawBody: Buffer, signature: string): Promise<{ ok: true; noop?: boolean; ignored?: boolean }> {
    const result = this.provider.verifyWebhook(rawBody, signature);
    if (!result) {
      await this.audit.log({ action: 'payment.webhook_invalid', resourceType: 'payment', metadata: { reason: 'bad_signature' } });
      throw new ForbiddenException({ code: 'WEBHOOK_INVALID_SIGNATURE', message: 'Invalid webhook signature' });
    }

    const payment = await this.prisma.payment.findUnique({ where: { providerOrderId: result.providerOrderId } });
    if (!payment) {
      // Unknown order: ack (200) to stop provider retries, but change nothing and record it.
      await this.audit.log({ action: 'payment.webhook_unmatched', resourceType: 'payment', metadata: { providerOrderId: result.providerOrderId, event: result.event } });
      return { ok: true, ignored: true };
    }
    // Idempotent replay: a final-state payment is acknowledged without re-transitioning.
    if (payment.status !== 'PENDING') return { ok: true, noop: true };

    if (result.status === 'failed') {
      await this.prisma.$transaction(async (tx) => {
        await tx.payment.update({ where: { id: payment.id }, data: { status: 'FAILED', failureReason: 'provider_reported_failure', providerPaymentId: result.providerPaymentId } });
        await this.audit.log({ action: 'payment.failed', resourceType: 'payment', resourceId: payment.id, subjectUserId: payment.patientId, metadata: { providerPaymentId: result.providerPaymentId } }, tx);
      });
      await this.notifications.dispatch(payment.patientId, 'PUSH', NOTIFICATION_TEMPLATES.PAYMENT_FAILED_PATIENT, { appointmentId: payment.appointmentId, paymentId: payment.id });
      return { ok: true };
    }

    if (result.status !== 'captured') return { ok: true, ignored: true };

    // Amount tamper guard: provider amount must equal the server-priced amount.
    if (result.amountPaise !== payment.amountPaise) {
      await this.prisma.payment.update({ where: { id: payment.id }, data: { status: 'SUCCESSFUL', providerPaymentId: result.providerPaymentId, capturedAt: new Date(), requiresRefund: true, method: mapMethod(result.method) } });
      await this.audit.log({ action: 'payment.amount_mismatch', resourceType: 'payment', resourceId: payment.id, subjectUserId: payment.patientId, metadata: { expected: payment.amountPaise, received: result.amountPaise } });
      return { ok: true };
    }

    // Atomic: mark SUCCESSFUL and try HELD->BOOKED (live hold only). Both commit together.
    const outcome = await this.prisma.$transaction(async (tx) => {
      const paid = await tx.payment.updateMany({
        where: { id: payment.id, status: 'PENDING' },
        data: { status: 'SUCCESSFUL', providerPaymentId: result.providerPaymentId, capturedAt: new Date(), method: mapMethod(result.method) },
      });
      if (paid.count === 0) return { booked: false, alreadyPaid: true } as const; // lost race to a replay

      const booked = await tx.appointment.updateMany({
        where: { id: payment.appointmentId, status: 'HELD', holdExpiresAt: { gt: new Date() } },
        data: { status: 'BOOKED' },
      });
      if (booked.count === 1) {
        await this.audit.log({ actorId: payment.patientId, actorRole: 'PATIENT', action: 'appointment.booked', resourceType: 'appointment', resourceId: payment.appointmentId, subjectUserId: payment.patientId, metadata: { paymentId: payment.id } }, tx);
        await this.audit.log({ action: 'payment.captured', resourceType: 'payment', resourceId: payment.id, subjectUserId: payment.patientId, metadata: { appointmentId: payment.appointmentId } }, tx);
        return { booked: true, alreadyPaid: false } as const;
      }
      // Hold lapsed / appointment cancelled meanwhile -> money taken, no slot -> refund path.
      await tx.payment.update({ where: { id: payment.id }, data: { requiresRefund: true } });
      await this.audit.log({ action: 'payment.captured_unfulfilled', resourceType: 'payment', resourceId: payment.id, subjectUserId: payment.patientId, metadata: { appointmentId: payment.appointmentId } }, tx);
      return { booked: false, alreadyPaid: false } as const;
    });

    if (outcome.alreadyPaid) return { ok: true, noop: true };
    if (outcome.booked) {
      const appt = await this.prisma.appointment.findUnique({ where: { id: payment.appointmentId } });
      const payload = { appointmentId: payment.appointmentId, code: appt?.appointmentCode ?? null, startsAt: appt?.startsAt.toISOString() ?? null, consultationType: appt?.consultationType ?? null };
      await this.notifications.dispatch(payment.patientId, 'PUSH', NOTIFICATION_TEMPLATES.BOOKING_CONFIRMED_PATIENT, payload); // FR-13
      await this.notifications.dispatch(appt!.doctorId, 'PUSH', NOTIFICATION_TEMPLATES.BOOKING_CONFIRMED_DOCTOR, payload);     // FR-13
    }
    return { ok: true };
  }

  /** FR-15 refund (full or partial). BR-05 policy hook; appointment state is owned by cancellation (P5). */
  async refund(actor: AuthUser, paymentId: string, input: RefundPaymentInput, ip?: string) {
    if (actor.role !== 'ADMIN') throw new ForbiddenException({ code: 'FORBIDDEN_ROLE', message: 'Admin only' });
    const p = await this.prisma.payment.findUnique({ where: { id: paymentId } });
    if (!p) throw new NotFoundException({ code: 'PAYMENT_NOT_FOUND', message: 'Payment not found' });
    if (p.status !== 'SUCCESSFUL' && p.status !== 'PARTIALLY_REFUNDED') {
      throw new ConflictException({ code: 'NOT_REFUNDABLE', message: 'Only a successful payment can be refunded' });
    }
    const remaining = p.amountPaise - p.refundedPaise;
    const amount = input.amountPaise ?? remaining;
    if (amount <= 0 || amount > remaining) {
      throw new BadRequestException({ code: 'BAD_REFUND_AMOUNT', message: `Refund must be between 1 and ${remaining} paise` });
    }
    if (!p.providerPaymentId) throw new ConflictException({ code: 'NO_PROVIDER_PAYMENT', message: 'Payment was never captured at the provider' });

    const rz = await this.provider.refund({ providerPaymentId: p.providerPaymentId, amountPaise: amount, reason: input.reason });
    const newRefunded = p.refundedPaise + amount;
    const status = newRefunded >= p.amountPaise ? 'REFUNDED' : 'PARTIALLY_REFUNDED';
    const updated = await this.prisma.payment.update({ where: { id: p.id }, data: { status, refundedPaise: newRefunded } });
    await this.audit.log({
      actorId: actor.id, actorRole: 'ADMIN', action: 'payment.refunded', resourceType: 'payment', resourceId: p.id,
      subjectUserId: p.patientId, ip, metadata: { amountPaise: amount, status, providerRefundId: rz.refundId, reason: input.reason ?? null },
    });
    await this.notifications.dispatch(p.patientId, 'PUSH', NOTIFICATION_TEMPLATES.PAYMENT_REFUNDED_PATIENT, { paymentId: p.id, amountPaise: amount, status });
    return toDto(updated);
  }

  async getStatus(actor: AuthUser, paymentId: string) {
    const p = await this.prisma.payment.findUnique({ where: { id: paymentId } });
    if (!p) throw new NotFoundException({ code: 'PAYMENT_NOT_FOUND', message: 'Payment not found' });
    if (actor.role !== 'ADMIN' && p.patientId !== actor.id) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Not your payment' });
    }
    return toDto(p);
  }
}