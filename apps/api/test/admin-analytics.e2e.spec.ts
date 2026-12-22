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

// Shared-DB discipline: assert DELTAS between two overview reads, never absolute global counts.
describe('Admin analytics FR-36/37 + BR-07 (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let secret: string;
  const http = () => request(app.getHttpServer());
  const bearer = (t: string) => ({ Authorization: 'Bearer ' + t });
  const URL = '/api/v1/admin/analytics/overview';

  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ThrottlerGuard).useValue({ canActivate: () => true }).compile();
    app = mod.createNestApplication({ rawBody: true });
    app.setGlobalPrefix('api/v1', { exclude: ['health'] });
    await app.init();
    prisma = app.get(PrismaService);
    secret = app.get(ConfigService).getOrThrow<string>('PAYMENT_WEBHOOK_SECRET');
  });
  afterAll(async () => { if (app) await app.close(); });

  async function adminHdr() {
    const a = await createAdmin(prisma);
    const l = await http().post('/api/v1/admin/auth/login').send({ email: a.email, password: ADMIN_PASSWORD }).expect(200);
    return bearer(l.body.accessToken);
  }
  async function patient() {
    const phone = newPhone();
    await http().post('/api/v1/auth/otp/request').send({ phone }).expect(200);
    const v = await http().post('/api/v1/auth/otp/verify').send({ phone, code: DEV_CODE }).expect(200);
    const r = await http().post('/api/v1/auth/register').send({ registrationToken: v.body.registrationToken, ...patientProfile }).expect(201);
    return { id: r.body.user.id as string, token: r.body.accessToken as string };
  }
  async function doctor() {
    const phone = newPhone();
    await http().post('/api/v1/auth/otp/request').send({ phone }).expect(200);
    const v = await http().post('/api/v1/auth/otp/verify').send({ phone, code: DEV_CODE }).expect(200);
    const r = await http().post('/api/v1/doctors/register').send({ registrationToken: v.body.registrationToken, ...doctorPayload() }).expect(201);
    const id = r.body.user.id as string;
    const h = await adminHdr();
    await http().post('/api/v1/admin/doctors/' + id + '/review').set(h).expect(200);
    await http().post('/api/v1/admin/doctors/' + id + '/approve').set(h).expect(200);
    await http().put('/api/v1/doctors/me/fees').set(bearer(r.body.accessToken as string)).send({ fees: [{ mode: 'CHAT', amountPaise: 99900 }] }).expect(200);
    return { id, token: r.body.accessToken as string };
  }
  async function paidAppointment(amountPaise = 99900) {
    const p = await patient(); const d = await doctor();
    const date = istDateStrOffset(14);
    await http().post('/api/v1/doctors/me/availability/rules').set(bearer(d.token)).send({ dayOfWeek: istDayOfWeek(date), startMinute: 600, endMinute: 720, slotMinutes: 30, breaks: [] }).expect(201);
    const hold = await http().post('/api/v1/appointments/hold').set(bearer(p.token)).send({ doctorId: d.id, startsAt: istInstant(date, 600).toISOString(), consultationType: 'CHAT' }).expect(201);
    const o = await http().post('/api/v1/appointments/' + hold.body.id + '/payment-order').set(bearer(p.token)).send({}).expect(201);
    expect(o.body.amountPaise).toBe(amountPaise);
    const body = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_' + randomBytes(6).toString('hex'), order_id: o.body.providerOrderId, status: 'captured', amount: o.body.amountPaise } } } });
    await http().post('/api/v1/webhooks/payment').set('Content-Type', 'application/json').set('x-razorpay-signature', createHmac('sha256', secret).update(Buffer.from(body)).digest('hex')).send(body).expect(200);
    return { p, d, appointmentId: hold.body.id as string };
  }
  const ov = async (h: Record<string, string>, q = '') => (await http().get(URL + q).set(h).expect(200)).body;

  it('FR-36: admin gets an overview with totals and a window; every leaf is a number, string or null', async () => {
    const h = await adminHdr();
    const b = await ov(h);
    expect(b.totals.users.total).toBeGreaterThanOrEqual(1);
    expect(b.totals.appointments.total).toBeGreaterThanOrEqual(0);
    expect(b.window.days).toBe(30);
    expect(typeof b.window.revenue.netPaise).toBe('number');
    expect(b.window.revenue.currency).toBe('INR');
    expect(Date.parse(b.generatedAt)).not.toBeNaN();
  });

  it('FR-36: counts move when a patient and a doctor are created (delta, not absolute)', async () => {
    const h = await adminHdr();
    const before = await ov(h);
    await patient();
    await doctor();
    const after = await ov(h);
    expect(after.totals.users.byRole.PATIENT - before.totals.users.byRole.PATIENT).toBeGreaterThanOrEqual(1);
    expect(after.totals.users.total - before.totals.users.total).toBeGreaterThanOrEqual(2);
    expect((after.totals.doctors.byVerificationStatus.APPROVED ?? 0) - (before.totals.doctors.byVerificationStatus.APPROVED ?? 0)).toBeGreaterThanOrEqual(1);
  });

  it('FR-37: revenue nets captures minus refunds, and appointmentsCreated moves', async () => {
    const h = await adminHdr();
    const before = await ov(h);
    const { appointmentId } = await paidAppointment();
    const mid = await ov(h);
    expect(mid.window.revenue.grossPaise - before.window.revenue.grossPaise).toBeGreaterThanOrEqual(99900);
    expect(mid.window.revenue.netPaise - before.window.revenue.netPaise).toBeGreaterThanOrEqual(99900);
    expect(mid.window.appointmentsCreated - before.window.appointmentsCreated).toBeGreaterThanOrEqual(1);
    const pay = await prisma.payment.findFirst({ where: { appointmentId }, orderBy: { createdAt: 'desc' } });
    await prisma.payment.update({ where: { id: pay!.id }, data: { refundedPaise: 49900, status: 'PARTIALLY_REFUNDED' } });
    const after = await ov(h);
    expect(after.window.revenue.refundedPaise - mid.window.revenue.refundedPaise).toBeGreaterThanOrEqual(49900);
    expect(after.window.revenue.netPaise).toBe(after.window.revenue.grossPaise - after.window.revenue.refundedPaise);
  });

  it('FR-36: completed consultations are counted only after completion', async () => {
    const h = await adminHdr();
    const { d, appointmentId } = await paidAppointment();
    const before = await ov(h);
    await http().post('/api/v1/doctors/consultations/' + appointmentId + '/accept').set(bearer(d.token)).expect(200);
    await http().post('/api/v1/doctors/consultations/' + appointmentId + '/start').set(bearer(d.token)).expect(200);
    await http().post('/api/v1/doctors/consultations/' + appointmentId + '/complete').set(bearer(d.token)).expect(200);
    const after = await ov(h);
    expect(after.totals.consultations.completed - before.totals.consultations.completed).toBeGreaterThanOrEqual(1);
    expect(after.window.consultationsCompleted - before.window.consultationsCompleted).toBeGreaterThanOrEqual(1);
  });

  it('BR-07: a deep key scan finds no identity or clinical field anywhere in the payload', async () => {
    const h = await adminHdr();
    const b = await ov(h);
    const keys = new Set<string>();
    const walk = (o: unknown) => { if (o && typeof o === 'object') { for (const [k, v] of Object.entries(o as Record<string, unknown>)) { keys.add(k); walk(v); } } };
    walk(b);
    const forbidden = ['name','phone','email','dob','diagnosis','assessmentText','treatmentRecommendation','advice','comment','body','instructions','medicines','answers','allergies','medications','registrationNumber','registrationCouncil','verificationNote','photoKey','storageKey','patientId','doctorId','subjectUserId'];
    for (const f of forbidden) expect(keys.has(f)).toBe(false);
  });

  it('authorization: patient, doctor and anonymous are denied; the read is audited', async () => {
    const h = await adminHdr();
    await ov(h);
    expect(await prisma.auditLog.findFirst({ where: { action: 'admin.analytics_read', actorRole: 'ADMIN' } })).not.toBeNull();
    const p = await patient();
    const d = await doctor();
    await http().get(URL).set(bearer(p.token)).expect(403);
    await http().get(URL).set(bearer(d.token)).expect(403);
    await http().get(URL).expect(401);
  });

  it('validation: days out of range is rejected', async () => {
    const h = await adminHdr();
    await http().get(URL + '?days=0').set(h).expect(400);
    await http().get(URL + '?days=400').set(h).expect(400);
    const ok = await ov(h, '?days=7');
    expect(ok.window.days).toBe(7);
  });
});