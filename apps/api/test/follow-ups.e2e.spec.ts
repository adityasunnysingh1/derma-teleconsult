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

describe('Follow-up booking + reminders FR-24/25 (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let secret: string;
  const http = () => request(app.getHttpServer());
  const bearer = (t: string) => ({ Authorization: 'Bearer ' + t });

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
    const a = await createAdmin(prisma);
    const l = await http().post('/api/v1/admin/auth/login').send({ email: a.email, password: ADMIN_PASSWORD }).expect(200);
    const h = bearer(l.body.accessToken);
    await http().post('/api/v1/admin/doctors/' + id + '/review').set(h).expect(200);
    await http().post('/api/v1/admin/doctors/' + id + '/approve').set(h).expect(200);
    return { id, token: r.body.accessToken as string };
  }
  async function adminHdr() {
    const a = await createAdmin(prisma);
    const l = await http().post('/api/v1/admin/auth/login').send({ email: a.email, password: ADMIN_PASSWORD }).expect(200);
    return bearer(l.body.accessToken);
  }
  async function capture(apptId: string, token: string) {
    const o = await http().post('/api/v1/appointments/' + apptId + '/payment-order').set(bearer(token)).send({}).expect(201);
    const body = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_' + randomBytes(6).toString('hex'), order_id: o.body.providerOrderId, status: 'captured', amount: o.body.amountPaise } } } });
    await http().post('/api/v1/webhooks/payment').set('Content-Type', 'application/json').set('x-razorpay-signature', createHmac('sha256', secret).update(Buffer.from(body)).digest('hex')).send(body).expect(200);
    return o.body;
  }
  // Prior consultation on day+7; a follow-up-capable rule on day+8 (different weekday, no overlap).
  async function setup(opts: { complete?: boolean; fuFee?: boolean } = {}) {
    const complete = opts.complete !== false;
    const fuFee = opts.fuFee !== false;
    const p = await patient(); const d = await doctor();
    const fees = fuFee
      ? [{ mode: 'CHAT', amountPaise: 99900 }, { mode: 'FOLLOW_UP', amountPaise: 49900 }]
      : [{ mode: 'CHAT', amountPaise: 99900 }];
    await http().put('/api/v1/doctors/me/fees').set(bearer(d.token)).send({ fees }).expect(200);
    const date = istDateStrOffset(7);
    await http().post('/api/v1/doctors/me/availability/rules').set(bearer(d.token)).send({ dayOfWeek: istDayOfWeek(date), startMinute: 600, endMinute: 720, slotMinutes: 30, breaks: [] }).expect(201);
    const hold = await http().post('/api/v1/appointments/hold').set(bearer(p.token)).send({ doctorId: d.id, startsAt: istInstant(date, 600).toISOString(), consultationType: 'CHAT' }).expect(201);
    await capture(hold.body.id, p.token);
    await http().post('/api/v1/doctors/consultations/' + hold.body.id + '/accept').set(bearer(d.token)).expect(200);
    if (complete) {
      await http().post('/api/v1/doctors/consultations/' + hold.body.id + '/start').set(bearer(d.token)).expect(200);
      await http().post('/api/v1/doctors/consultations/' + hold.body.id + '/complete').set(bearer(d.token)).expect(200);
    }
    const fuDate = istDateStrOffset(8);
    await http().post('/api/v1/doctors/me/availability/rules').set(bearer(d.token)).send({ dayOfWeek: istDayOfWeek(fuDate), startMinute: 600, endMinute: 720, slotMinutes: 30, breaks: [] }).expect(201);
    const c = await prisma.consultation.findUnique({ where: { appointmentId: hold.body.id } });
    return { p, d, cid: c!.id, priorApptId: hold.body.id as string, fuDate, fuStart: istInstant(fuDate, 600).toISOString() };
  }

  it('FR-24: books a FOLLOW_UP linked to the prior consultation; doctor notified; audited', async () => {
    const s = await setup();
    const r = await http().post('/api/v1/consultations/' + s.cid + '/follow-up').set(bearer(s.p.token)).send({ startsAt: s.fuStart }).expect(201);
    expect(r.body.consultationType).toBe('FOLLOW_UP');
    expect(r.body.followUpOfId).toBe(s.priorApptId);
    expect(r.body.status).toBe('HELD');
    expect(r.body.doctorId).toBe(s.d.id);
    expect(await prisma.auditLog.findFirst({ where: { action: 'followup.booked', resourceId: r.body.id } })).not.toBeNull();
    expect(await prisma.notification.findFirst({ where: { userId: s.d.id, template: 'followup.booked.doctor' } })).not.toBeNull();
  });

  it('FR-24: refuses a follow-up while the prior consultation is not COMPLETED', async () => {
    const s = await setup({ complete: false });
    const r = await http().post('/api/v1/consultations/' + s.cid + '/follow-up').set(bearer(s.p.token)).send({ startsAt: s.fuStart }).expect(409);
    expect(r.body.code).toBe('NOT_COMPLETED');
  });

  it('authorization: another patient, the doctor and anonymous cannot book the follow-up', async () => {
    const s = await setup();
    const other = await patient();
    await http().post('/api/v1/consultations/' + s.cid + '/follow-up').set(bearer(other.token)).send({ startsAt: s.fuStart }).expect(403);
    await http().post('/api/v1/consultations/' + s.cid + '/follow-up').set(bearer(s.d.token)).send({ startsAt: s.fuStart }).expect(403);
    await http().post('/api/v1/consultations/' + s.cid + '/follow-up').send({ startsAt: s.fuStart }).expect(401);
    expect(await prisma.appointment.count({ where: { followUpOfId: s.priorApptId } })).toBe(0);
  });

  it('pricing: FOLLOW_UP fee is required and is the amount charged (server-side, BR-04)', async () => {
    const noFee = await setup({ fuFee: false });
    const miss = await http().post('/api/v1/consultations/' + noFee.cid + '/follow-up').set(bearer(noFee.p.token)).send({ startsAt: noFee.fuStart }).expect(409);
    expect(miss.body.code).toBe('FEE_NOT_CONFIGURED');
    const s = await setup();
    const fu = await http().post('/api/v1/consultations/' + s.cid + '/follow-up').set(bearer(s.p.token)).send({ startsAt: s.fuStart }).expect(201);
    const order = await capture(fu.body.id, s.p.token);
    expect(order.amountPaise).toBe(49900);
    const after = await prisma.appointment.findUnique({ where: { id: fu.body.id } });
    expect(after!.status).toBe('BOOKED');
  });

  it('FR-24: only one active follow-up per prior consultation', async () => {
    const s = await setup();
    await http().post('/api/v1/consultations/' + s.cid + '/follow-up').set(bearer(s.p.token)).send({ startsAt: s.fuStart }).expect(201);
    const second = istInstant(s.fuDate, 630).toISOString();
    const dup = await http().post('/api/v1/consultations/' + s.cid + '/follow-up').set(bearer(s.p.token)).send({ startsAt: second }).expect(409);
    expect(dup.body.code).toBe('FOLLOW_UP_ALREADY_BOOKED');
    expect(await prisma.appointment.count({ where: { followUpOfId: s.priorApptId } })).toBe(1);
  });

  it('slot validation is inherited: a time outside the rules is rejected', async () => {
    const s = await setup();
    const outside = istInstant(s.fuDate, 900).toISOString();
    const r = await http().post('/api/v1/consultations/' + s.cid + '/follow-up').set(bearer(s.p.token)).send({ startsAt: outside }).expect(409);
    expect(r.body.code).toBe('SLOT_UNAVAILABLE');
  });

  it('FR-25: reminders dispatch once inside the window and are idempotent; admin only', async () => {
    const s = await setup();
    const fu = await http().post('/api/v1/consultations/' + s.cid + '/follow-up').set(bearer(s.p.token)).send({ startsAt: s.fuStart }).expect(201);
    await capture(fu.body.id, s.p.token);
    // Move the booked follow-up deterministically inside the 24h window.
    const start = new Date(Date.now() + 2 * 3600_000);
    await prisma.appointment.update({ where: { id: fu.body.id }, data: { startsAt: start, endsAt: new Date(start.getTime() + 30 * 60_000) } });
    await http().post('/api/v1/reminders/dispatch').set(bearer(s.p.token)).expect(403);
    const ah = await adminHdr();
    const first = await http().post('/api/v1/reminders/dispatch').set(ah).expect(200);
    expect(first.body.sent).toBeGreaterThanOrEqual(1);
    const stamped = await prisma.appointment.findUnique({ where: { id: fu.body.id } });
    expect(stamped!.reminderSentAt).not.toBeNull();
    expect(await prisma.notification.findFirst({ where: { userId: s.p.id, template: 'followup.reminder.patient' } })).not.toBeNull();
    expect(await prisma.notification.findFirst({ where: { userId: s.d.id, template: 'followup.reminder.doctor' } })).not.toBeNull();
    await http().post('/api/v1/reminders/dispatch').set(ah).expect(200);
    const again = await prisma.appointment.findUnique({ where: { id: fu.body.id } });
    expect(again!.reminderSentAt!.toISOString()).toBe(stamped!.reminderSentAt!.toISOString());
    expect(await prisma.notification.count({ where: { userId: s.p.id, template: 'followup.reminder.patient' } })).toBe(1);
    expect(await prisma.auditLog.findFirst({ where: { action: 'consultation.reminder_sent', resourceId: fu.body.id } })).not.toBeNull();
  });

  it('follow-ups/me is role-scoped: patient and treating doctor see it, a stranger does not', async () => {
    const s = await setup();
    const fu = await http().post('/api/v1/consultations/' + s.cid + '/follow-up').set(bearer(s.p.token)).send({ startsAt: s.fuStart }).expect(201);
    const pm = await http().get('/api/v1/follow-ups/me').set(bearer(s.p.token)).expect(200);
    expect(pm.body.items.some((x: { id: string }) => x.id === fu.body.id)).toBe(true);
    const dm = await http().get('/api/v1/follow-ups/me').set(bearer(s.d.token)).expect(200);
    const dmine = dm.body.items.find((x: { id: string }) => x.id === fu.body.id);
    expect(dmine).toBeDefined();
    expect(dmine.patientName).toBeTruthy();
    const stranger = await patient();
    const sm = await http().get('/api/v1/follow-ups/me').set(bearer(stranger.token)).expect(200);
    expect(sm.body.items.some((x: { id: string }) => x.id === fu.body.id)).toBe(false);
    await http().get('/api/v1/follow-ups/me').expect(401);
  });

  it('validation: a malformed startsAt is rejected', async () => {
    const s = await setup();
    await http().post('/api/v1/consultations/' + s.cid + '/follow-up').set(bearer(s.p.token)).send({ startsAt: 'not-a-date' }).expect(400);
    await http().get('/api/v1/follow-ups/me?pageSize=999').set(bearer(s.p.token)).expect(400);
  });
});