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

describe('Reviews + doctor rating FR-27/28/29 + BR-07 (e2e)', () => {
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
  async function consultation(complete: boolean) {
    const p = await patient(); const d = await doctor();
    await http().put('/api/v1/doctors/me/fees').set(bearer(d.token)).send({ fees: [{ mode: 'CHAT', amountPaise: 99900 }] }).expect(200);
    const date = istDateStrOffset(5);
    await http().post('/api/v1/doctors/me/availability/rules').set(bearer(d.token)).send({ dayOfWeek: istDayOfWeek(date), startMinute: 600, endMinute: 720, slotMinutes: 30, breaks: [] }).expect(201);
    const hold = await http().post('/api/v1/appointments/hold').set(bearer(p.token)).send({ doctorId: d.id, startsAt: istInstant(date, 600).toISOString(), consultationType: 'CHAT' }).expect(201);
    const o = await http().post('/api/v1/appointments/' + hold.body.id + '/payment-order').set(bearer(p.token)).send({}).expect(201);
    const body = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_' + randomBytes(6).toString('hex'), order_id: o.body.providerOrderId, status: 'captured', amount: o.body.amountPaise } } } });
    await http().post('/api/v1/webhooks/payment').set('Content-Type', 'application/json').set('x-razorpay-signature', createHmac('sha256', secret).update(Buffer.from(body)).digest('hex')).send(body).expect(200);
    await http().post('/api/v1/doctors/consultations/' + hold.body.id + '/accept').set(bearer(d.token)).expect(200);
    if (complete) {
      await http().post('/api/v1/doctors/consultations/' + hold.body.id + '/start').set(bearer(d.token)).expect(200);
      await http().post('/api/v1/doctors/consultations/' + hold.body.id + '/complete').set(bearer(d.token)).expect(200);
    }
    const c = await prisma.consultation.findUnique({ where: { appointmentId: hold.body.id } });
    return { p, d, cid: c!.id };
  }

  it('FR-27: patient reviews a COMPLETED consultation; doctor notified; audited', async () => {
    const { p, d, cid } = await consultation(true);
    const r = await http().post('/api/v1/consultations/' + cid + '/review').set(bearer(p.token)).send({ rating: 5, comment: 'Very thorough and kind.' }).expect(201);
    expect(r.body.rating).toBe(5);
    expect(r.body.consultationId).toBe(cid);
    expect(await prisma.auditLog.findFirst({ where: { action: 'review.created', resourceId: r.body.id } })).not.toBeNull();
    expect(await prisma.notification.findFirst({ where: { userId: d.id, template: 'review.received.doctor' } })).not.toBeNull();
  });

  it('FR-27: cannot review before COMPLETED, and cannot review twice', async () => {
    const open = await consultation(false);
    const early = await http().post('/api/v1/consultations/' + open.cid + '/review').set(bearer(open.p.token)).send({ rating: 4 }).expect(409);
    expect(early.body.code).toBe('NOT_COMPLETED');
    const done = await consultation(true);
    await http().post('/api/v1/consultations/' + done.cid + '/review').set(bearer(done.p.token)).send({ rating: 4 }).expect(201);
    const dup = await http().post('/api/v1/consultations/' + done.cid + '/review').set(bearer(done.p.token)).send({ rating: 1 }).expect(409);
    expect(dup.body.code).toBe('ALREADY_REVIEWED');
    expect(await prisma.review.count({ where: { consultationId: done.cid } })).toBe(1);
  });

  it('authorization: other patient, doctor, admin and anonymous cannot create a review', async () => {
    const { p, d, cid } = await consultation(true);
    const other = await patient();
    await http().post('/api/v1/consultations/' + cid + '/review').set(bearer(other.token)).send({ rating: 5 }).expect(403);
    await http().post('/api/v1/consultations/' + cid + '/review').set(bearer(d.token)).send({ rating: 5 }).expect(403);
    const a = await createAdmin(prisma);
    const l = await http().post('/api/v1/admin/auth/login').send({ email: a.email, password: ADMIN_PASSWORD }).expect(200);
    await http().post('/api/v1/consultations/' + cid + '/review').set(bearer(l.body.accessToken)).send({ rating: 5 }).expect(403);
    await http().post('/api/v1/consultations/' + cid + '/review').send({ rating: 5 }).expect(401);
    expect(await prisma.review.count({ where: { consultationId: cid } })).toBe(0);
    expect(p.id).toBeTruthy();
  });

  it('FR-28/29 + BR-07: public aggregate is correct and leaks no patient identity', async () => {
    const a = await consultation(true);
    await http().post('/api/v1/consultations/' + a.cid + '/review').set(bearer(a.p.token)).send({ rating: 5, comment: 'Excellent' }).expect(201);
    const pub = await http().get('/api/v1/doctors/' + a.d.id + '/reviews').expect(200);
    expect(pub.body.ratingCount).toBe(1);
    expect(pub.body.ratingAvg).toBe(5);
    expect(pub.body.items).toHaveLength(1);
    const item = pub.body.items[0];
    for (const bad of ['patientId', 'patient', 'patientName', 'phone', 'email', 'consultationId', 'doctorId']) { expect(Object.keys(item)).not.toContain(bad); }
    expect(item.comment).toBe('Excellent');
  });

  it('FR-28: aggregate averages across consultations for the same doctor', async () => {
    const first = await consultation(true);
    await http().post('/api/v1/consultations/' + first.cid + '/review').set(bearer(first.p.token)).send({ rating: 5 }).expect(201);
    const p2 = await patient();
    const date = istDateStrOffset(6);
    await http().post('/api/v1/doctors/me/availability/rules').set(bearer(first.d.token)).send({ dayOfWeek: istDayOfWeek(date), startMinute: 600, endMinute: 660, slotMinutes: 30, breaks: [] }).expect(201);
    const hold = await http().post('/api/v1/appointments/hold').set(bearer(p2.token)).send({ doctorId: first.d.id, startsAt: istInstant(date, 600).toISOString(), consultationType: 'CHAT' }).expect(201);
    const o = await http().post('/api/v1/appointments/' + hold.body.id + '/payment-order').set(bearer(p2.token)).send({}).expect(201);
    const body = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_' + randomBytes(6).toString('hex'), order_id: o.body.providerOrderId, status: 'captured', amount: o.body.amountPaise } } } });
    await http().post('/api/v1/webhooks/payment').set('Content-Type', 'application/json').set('x-razorpay-signature', createHmac('sha256', secret).update(Buffer.from(body)).digest('hex')).send(body).expect(200);
    await http().post('/api/v1/doctors/consultations/' + hold.body.id + '/accept').set(bearer(first.d.token)).expect(200);
    await http().post('/api/v1/doctors/consultations/' + hold.body.id + '/start').set(bearer(first.d.token)).expect(200);
    await http().post('/api/v1/doctors/consultations/' + hold.body.id + '/complete').set(bearer(first.d.token)).expect(200);
    const c2 = await prisma.consultation.findUnique({ where: { appointmentId: hold.body.id } });
    await http().post('/api/v1/consultations/' + c2!.id + '/review').set(bearer(p2.token)).send({ rating: 3 }).expect(201);
    const pub = await http().get('/api/v1/doctors/' + first.d.id + '/reviews').expect(200);
    expect(pub.body.ratingCount).toBe(2);
    expect(pub.body.ratingAvg).toBe(4);
  });

  it('participant read + own-list scoping', async () => {
    const { p, d, cid } = await consultation(true);
    await http().post('/api/v1/consultations/' + cid + '/review').set(bearer(p.token)).send({ rating: 4 }).expect(201);
    const asPatient = await http().get('/api/v1/consultations/' + cid + '/review').set(bearer(p.token)).expect(200);
    expect(asPatient.body.review.consultationId).toBe(cid);
    const asDoctor = await http().get('/api/v1/consultations/' + cid + '/review').set(bearer(d.token)).expect(200);
    expect(Object.keys(asDoctor.body.review)).not.toContain('consultationId');
    const stranger = await patient();
    await http().get('/api/v1/consultations/' + cid + '/review').set(bearer(stranger.token)).expect(403);
    const mine = await http().get('/api/v1/reviews/me').set(bearer(p.token)).expect(200);
    expect(mine.body.items.some((x: { consultationId: string }) => x.consultationId === cid)).toBe(true);
    const otherMine = await http().get('/api/v1/reviews/me').set(bearer(stranger.token)).expect(200);
    expect(otherMine.body.items.some((x: { consultationId: string }) => x.consultationId === cid)).toBe(false);
  });

  it('FR-27 append-only: a review cannot be updated or deleted at the DB', async () => {
    const { p, cid } = await consultation(true);
    const r = await http().post('/api/v1/consultations/' + cid + '/review').set(bearer(p.token)).send({ rating: 5 }).expect(201);
    await expect(prisma.review.update({ where: { id: r.body.id }, data: { rating: 1 } })).rejects.toThrow();
    await expect(prisma.review.delete({ where: { id: r.body.id } })).rejects.toThrow();
  });

  it('validation: rating out of range and bad pageSize rejected', async () => {
    const { p, cid } = await consultation(true);
    await http().post('/api/v1/consultations/' + cid + '/review').set(bearer(p.token)).send({ rating: 0 }).expect(400);
    await http().post('/api/v1/consultations/' + cid + '/review').set(bearer(p.token)).send({ rating: 6 }).expect(400);
    await http().get('/api/v1/reviews/me?pageSize=999').set(bearer(p.token)).expect(400);
  });
});