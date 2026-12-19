import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { createHmac, randomBytes } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { istDateStrOffset, istDayOfWeek, istInstant } from '../src/common/time';
import { PrismaService } from '../src/prisma/prisma.service';
import { ADMIN_PASSWORD, createAdmin, DEV_CODE, doctorPayload, newPhone, patientProfile } from './helpers';

describe('Booking + payment FR-11/12/13/14/15 + BR-04 (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let webhookSecret: string;
  const http = () => request(app.getHttpServer());
  const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

  beforeAll(async () => {
    // rawBody:true is REQUIRED so the webhook HMAC verifies over the exact received bytes.
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ThrottlerGuard).useValue({ canActivate: () => true }).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    app.setGlobalPrefix('api/v1', { exclude: ['health'] });
    await app.init();
    prisma = app.get(PrismaService);
    webhookSecret = app.get(ConfigService).getOrThrow<string>('PAYMENT_WEBHOOK_SECRET');
  });
  afterAll(async () => { if (app) await app.close(); });

  async function registerPatient() {
    const phone = newPhone();
    await http().post('/api/v1/auth/otp/request').send({ phone }).expect(200);
    const v = await http().post('/api/v1/auth/otp/verify').send({ phone, code: DEV_CODE }).expect(200);
    const res = await http().post('/api/v1/auth/register').send({ registrationToken: v.body.registrationToken, ...patientProfile }).expect(201);
    return { id: res.body.user.id as string, token: res.body.accessToken as string };
  }

  // Approved doctor with a CHAT fee and a rule that yields slots ~3 days out.
  async function bookableDoctor(): Promise<{ id: string; token: string; slotStart: string; slotEnd: string; fee: number }> {
    const phone = newPhone();
    await http().post('/api/v1/auth/otp/request').send({ phone }).expect(200);
    const v = await http().post('/api/v1/auth/otp/verify').send({ phone, code: DEV_CODE }).expect(200);
    const reg = await http().post('/api/v1/doctors/register').send({ registrationToken: v.body.registrationToken, ...doctorPayload() }).expect(201);
    const id = reg.body.user.id as string;
    const docToken = reg.body.accessToken as string;
    const admin = await createAdmin(prisma);
    const login = await http().post('/api/v1/admin/auth/login').send({ email: admin.email, password: ADMIN_PASSWORD }).expect(200);
    const h = bearer(login.body.accessToken);
    await http().post(`/api/v1/admin/doctors/${id}/review`).set(h).expect(200);
    await http().post(`/api/v1/admin/doctors/${id}/approve`).set(h).expect(200);
    const fee = 99900; // Rs 999.00
    await http().put('/api/v1/doctors/me/fees').set(bearer(docToken)).send({ fees: [{ mode: 'CHAT', amountPaise: fee }] }).expect(200);
    const date = istDateStrOffset(3);
    await http().post('/api/v1/doctors/me/availability/rules').set(bearer(docToken))
      .send({ dayOfWeek: istDayOfWeek(date), startMinute: 600, endMinute: 720, slotMinutes: 30, breaks: [] }).expect(201);
    const start = istInstant(date, 600);
    const end = new Date(start.getTime() + 30 * 60_000);
    return { id, token: docToken, slotStart: start.toISOString(), slotEnd: end.toISOString(), fee };
  }

  async function holdSlot(patientToken: string, doc: { id: string; slotStart: string }) {
    const res = await http().post('/api/v1/appointments/hold').set(bearer(patientToken))
      .send({ doctorId: doc.id, startsAt: doc.slotStart, consultationType: 'CHAT' }).expect(201);
    return res.body.id as string;
  }

  function sign(bodyStr: string) {
    return createHmac('sha256', webhookSecret).update(Buffer.from(bodyStr, 'utf8')).digest('hex');
  }
  function capturedWebhook(orderId: string, amountPaise: number, payId = `pay_${randomBytes(6).toString('hex')}`) {
    const obj = { event: 'payment.captured', payload: { payment: { entity: { id: payId, order_id: orderId, status: 'captured', amount: amountPaise, method: 'upi' } } } };
    const str = JSON.stringify(obj);
    return { str, sig: sign(str) };
  }
  function failedWebhook(orderId: string, payId = `pay_${randomBytes(6).toString('hex')}`) {
    const obj = { event: 'payment.failed', payload: { payment: { entity: { id: payId, order_id: orderId, status: 'failed', amount: 0 } } } };
    const str = JSON.stringify(obj);
    return { str, sig: sign(str) };
  }
  const postWebhook = (str: string, sig: string) =>
    http().post('/api/v1/webhooks/payment').set('Content-Type', 'application/json').set('x-razorpay-signature', sig).send(str);

  it('FR-14: prices server-side from DoctorFee, never from the client', async () => {
    const p = await registerPatient();
    const doc = await bookableDoctor();
    const apptId = await holdSlot(p.token, doc);
    // Client tries to smuggle an amount; schema is strict so it is ignored/rejected, price stays fee.
    const res = await http().post(`/api/v1/appointments/${apptId}/payment-order`).set(bearer(p.token))
      .send({ method: 'UPI', amountPaise: 1 }).expect(201);
    expect(res.body.amountPaise).toBe(doc.fee);
    expect(res.body.status).toBe('PENDING');
    expect(res.body.providerOrderId).toMatch(/^stub_order_/);
    expect(res.body.appointmentCode).toMatch(/^DT-/);
    expect(res.body.clientSecret).toBeTruthy();
  });

  it('BR-04 happy path: verified capture books the slot + notifies both + audits', async () => {
    const p = await registerPatient();
    const doc = await bookableDoctor();
    const apptId = await holdSlot(p.token, doc);
    const before = await prisma.appointment.findUnique({ where: { id: apptId } });
    expect(before!.status).toBe('HELD'); // not accessible before server-confirmed payment

    const order = await http().post(`/api/v1/appointments/${apptId}/payment-order`).set(bearer(p.token)).send({ method: 'UPI' }).expect(201);
    const { str, sig } = capturedWebhook(order.body.providerOrderId, order.body.amountPaise);
    await postWebhook(str, sig).expect(200);

    const after = await prisma.appointment.findUnique({ where: { id: apptId } });
    expect(after!.status).toBe('BOOKED');
    const pay = await prisma.payment.findUnique({ where: { providerOrderId: order.body.providerOrderId } });
    expect(pay!.status).toBe('SUCCESSFUL');
    expect(pay!.requiresRefund).toBe(false);

    const patientNotif = await prisma.notification.findFirst({ where: { userId: p.id, template: 'booking.confirmed.patient', status: 'SENT' } });
    const doctorNotif = await prisma.notification.findFirst({ where: { userId: doc.id, template: 'booking.confirmed.doctor', status: 'SENT' } });
    expect(patientNotif).not.toBeNull(); // FR-13
    expect(doctorNotif).not.toBeNull();  // FR-13
    const bookedAudit = await prisma.auditLog.findFirst({ where: { action: 'appointment.booked', resourceId: apptId } });
    expect(bookedAudit).not.toBeNull(); // NFR-08
  });

  it('BR-04: invalid webhook signature is rejected and changes nothing', async () => {
    const p = await registerPatient();
    const doc = await bookableDoctor();
    const apptId = await holdSlot(p.token, doc);
    const order = await http().post(`/api/v1/appointments/${apptId}/payment-order`).set(bearer(p.token)).send({}).expect(201);
    const { str } = capturedWebhook(order.body.providerOrderId, order.body.amountPaise);
    const bad = createHmac('sha256', 'wrong-secret').update(Buffer.from(str)).digest('hex');
    const res = await postWebhook(str, bad).expect(403);
    expect(res.body.code).toBe('WEBHOOK_INVALID_SIGNATURE');
    const appt = await prisma.appointment.findUnique({ where: { id: apptId } });
    expect(appt!.status).toBe('HELD');
    const pay = await prisma.payment.findUnique({ where: { providerOrderId: order.body.providerOrderId } });
    expect(pay!.status).toBe('PENDING');
  });

  it('NFR-06/12: replaying the same capture is an idempotent no-op (single BOOKED transition)', async () => {
    const p = await registerPatient();
    const doc = await bookableDoctor();
    const apptId = await holdSlot(p.token, doc);
    const order = await http().post(`/api/v1/appointments/${apptId}/payment-order`).set(bearer(p.token)).send({}).expect(201);
    const { str, sig } = capturedWebhook(order.body.providerOrderId, order.body.amountPaise);
    await postWebhook(str, sig).expect(200);
    const second = await postWebhook(str, sig).expect(200);
    expect(second.body.noop).toBe(true);
    const bookedAudits = await prisma.auditLog.count({ where: { action: 'appointment.booked', resourceId: apptId } });
    expect(bookedAudits).toBe(1);
  });

  it('NFR-12: a second payment-order while PENDING returns the same order (no duplicate charge)', async () => {
    const p = await registerPatient();
    const doc = await bookableDoctor();
    const apptId = await holdSlot(p.token, doc);
    const a = await http().post(`/api/v1/appointments/${apptId}/payment-order`).set(bearer(p.token)).send({}).expect(201);
    const b = await http().post(`/api/v1/appointments/${apptId}/payment-order`).set(bearer(p.token)).send({}).expect(201);
    expect(b.body.id).toBe(a.body.id);
    expect(b.body.providerOrderId).toBe(a.body.providerOrderId);
  });

  it('FR-15: a failed capture marks FAILED and leaves the slot HELD (retryable), not booked', async () => {
    const p = await registerPatient();
    const doc = await bookableDoctor();
    const apptId = await holdSlot(p.token, doc);
    const order = await http().post(`/api/v1/appointments/${apptId}/payment-order`).set(bearer(p.token)).send({}).expect(201);
    const { str, sig } = failedWebhook(order.body.providerOrderId);
    await postWebhook(str, sig).expect(200);
    const pay = await prisma.payment.findUnique({ where: { providerOrderId: order.body.providerOrderId } });
    expect(pay!.status).toBe('FAILED');
    const appt = await prisma.appointment.findUnique({ where: { id: apptId } });
    expect(appt!.status).toBe('HELD');
    const notif = await prisma.notification.findFirst({ where: { userId: p.id, template: 'payment.failed.patient' } });
    expect(notif).not.toBeNull();
  });

  it('BR-04: capture after the hold lapsed takes money but books nothing -> requiresRefund', async () => {
    const p = await registerPatient();
    const doc = await bookableDoctor();
    const apptId = await holdSlot(p.token, doc);
    const order = await http().post(`/api/v1/appointments/${apptId}/payment-order`).set(bearer(p.token)).send({}).expect(201);
    // Simulate the 10-minute hold expiring before the (slow) gateway callback arrives.
    await prisma.appointment.update({ where: { id: apptId }, data: { holdExpiresAt: new Date(Date.now() - 1000) } });
    const { str, sig } = capturedWebhook(order.body.providerOrderId, order.body.amountPaise);
    await postWebhook(str, sig).expect(200);
    const appt = await prisma.appointment.findUnique({ where: { id: apptId } });
    expect(appt!.status).not.toBe('BOOKED'); // no paid access without a live slot
    const pay = await prisma.payment.findUnique({ where: { providerOrderId: order.body.providerOrderId } });
    expect(pay!.status).toBe('SUCCESSFUL');
    expect(pay!.requiresRefund).toBe(true);
    const audit = await prisma.auditLog.findFirst({ where: { action: 'payment.captured_unfulfilled', resourceId: pay!.id } });
    expect(audit).not.toBeNull();
  });

  it('BR-04/NFR-06: amount tampering in a signed webhook is refused for booking -> requiresRefund', async () => {
    const p = await registerPatient();
    const doc = await bookableDoctor();
    const apptId = await holdSlot(p.token, doc);
    const order = await http().post(`/api/v1/appointments/${apptId}/payment-order`).set(bearer(p.token)).send({}).expect(201);
    const { str, sig } = capturedWebhook(order.body.providerOrderId, order.body.amountPaise - 1); // under-reported amount
    await postWebhook(str, sig).expect(200);
    const appt = await prisma.appointment.findUnique({ where: { id: apptId } });
    expect(appt!.status).toBe('HELD');
    const pay = await prisma.payment.findUnique({ where: { providerOrderId: order.body.providerOrderId } });
    expect(pay!.requiresRefund).toBe(true);
    const audit = await prisma.auditLog.findFirst({ where: { action: 'payment.amount_mismatch', resourceId: pay!.id } });
    expect(audit).not.toBeNull();
  });

  it('FR-15/BR-05: admin full refund -> REFUNDED; partial -> PARTIALLY_REFUNDED; non-admin denied', async () => {
    const p = await registerPatient();
    const doc = await bookableDoctor();
    const apptId = await holdSlot(p.token, doc);
    const order = await http().post(`/api/v1/appointments/${apptId}/payment-order`).set(bearer(p.token)).send({}).expect(201);
    const { str, sig } = capturedWebhook(order.body.providerOrderId, order.body.amountPaise);
    await postWebhook(str, sig).expect(200);
    const payId = order.body.id as string;

    // patient cannot refund their own payment
    await http().post(`/api/v1/payments/${payId}/refund`).set(bearer(p.token)).send({}).expect(403);

    const admin = await createAdmin(prisma);
    const login = await http().post('/api/v1/admin/auth/login').send({ email: admin.email, password: ADMIN_PASSWORD }).expect(200);
    const ah = bearer(login.body.accessToken);
    const partial = await http().post(`/api/v1/payments/${payId}/refund`).set(ah).send({ amountPaise: 10000, reason: 'goodwill' }).expect(200);
    expect(partial.body.status).toBe('PARTIALLY_REFUNDED');
    expect(partial.body.refundedPaise).toBe(10000);
    const full = await http().post(`/api/v1/payments/${payId}/refund`).set(ah).send({ reason: 'cancel' }).expect(200); // remaining
    expect(full.body.status).toBe('REFUNDED');
    expect(full.body.refundedPaise).toBe(doc.fee);
    const notif = await prisma.notification.findFirst({ where: { userId: p.id, template: 'payment.refunded.patient' } });
    expect(notif).not.toBeNull();
  });

  it('authorization: another patient cannot order/refund/read someone else`s payment', async () => {
    const owner = await registerPatient();
    const doc = await bookableDoctor();
    const apptId = await holdSlot(owner.token, doc);
    const order = await http().post(`/api/v1/appointments/${apptId}/payment-order`).set(bearer(owner.token)).send({}).expect(201);
    const other = await registerPatient();
    await http().post(`/api/v1/appointments/${apptId}/payment-order`).set(bearer(other.token)).send({}).expect(403);
    await http().get(`/api/v1/payments/${order.body.id}`).set(bearer(other.token)).expect(403);
    await http().get(`/api/v1/payments/${order.body.id}`).set(bearer(owner.token)).expect(200);
    await http().get(`/api/v1/payments/${order.body.id}`).expect(401);
  });
});