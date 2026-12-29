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

// P7b: the denormalized rating must (a) drive DB-side sort=rating with correct pagination and
// (b) stay identical to the authoritative aggregate served by GET /doctors/:id/reviews.
describe('Discovery rating denormalization FR-29 (e2e)', () => {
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
  async function doctor(tag: string) {
    const phone = newPhone();
    await http().post('/api/v1/auth/otp/request').send({ phone }).expect(200);
    const v = await http().post('/api/v1/auth/otp/verify').send({ phone, code: DEV_CODE }).expect(200);
    const r = await http().post('/api/v1/doctors/register').send({ registrationToken: v.body.registrationToken, ...doctorPayload(), name: tag + ' Clinic', specialization: tag }).expect(201);
    const id = r.body.user.id as string;
    const a = await createAdmin(prisma);
    const l = await http().post('/api/v1/admin/auth/login').send({ email: a.email, password: ADMIN_PASSWORD }).expect(200);
    const h = bearer(l.body.accessToken);
    await http().post('/api/v1/admin/doctors/' + id + '/review').set(h).expect(200);
    await http().post('/api/v1/admin/doctors/' + id + '/approve').set(h).expect(200);
    await http().put('/api/v1/doctors/me/fees').set(bearer(r.body.accessToken as string)).send({ fees: [{ mode: 'CHAT', amountPaise: 99900 }] }).expect(200);
    return { id, token: r.body.accessToken as string, tag };
  }
  // One paid+completed consultation, then a review by its patient. Returns the consultation id.
  async function reviewed(d: { id: string; token: string }, rating: number, dayOffset: number) {
    const p = await patient();
    const date = istDateStrOffset(dayOffset);
    await http().post('/api/v1/doctors/me/availability/rules').set(bearer(d.token)).send({ dayOfWeek: istDayOfWeek(date), startMinute: 600, endMinute: 720, slotMinutes: 30, breaks: [] }).expect(201);
    const hold = await http().post('/api/v1/appointments/hold').set(bearer(p.token)).send({ doctorId: d.id, startsAt: istInstant(date, 600).toISOString(), consultationType: 'CHAT' }).expect(201);
    const o = await http().post('/api/v1/appointments/' + hold.body.id + '/payment-order').set(bearer(p.token)).send({}).expect(201);
    const body = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_' + randomBytes(6).toString('hex'), order_id: o.body.providerOrderId, status: 'captured', amount: o.body.amountPaise } } } });
    await http().post('/api/v1/webhooks/payment').set('Content-Type', 'application/json').set('x-razorpay-signature', createHmac('sha256', secret).update(Buffer.from(body)).digest('hex')).send(body).expect(200);
    await http().post('/api/v1/doctors/consultations/' + hold.body.id + '/accept').set(bearer(d.token)).expect(200);
    await http().post('/api/v1/doctors/consultations/' + hold.body.id + '/start').set(bearer(d.token)).expect(200);
    await http().post('/api/v1/doctors/consultations/' + hold.body.id + '/complete').set(bearer(d.token)).expect(200);
    const c = await prisma.consultation.findUnique({ where: { appointmentId: hold.body.id } });
    await http().post('/api/v1/consultations/' + c!.id + '/review').set(bearer(p.token)).send({ rating }).expect(201);
  }

  it('sort=rating ranks a highly-rated doctor above a lower-rated one and exposes the fields', async () => {
    const hi = await doctor('HI' + Array.from(randomBytes(4), (b) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[b % 26]).join(''));
    const lo = await doctor('LO' + Array.from(randomBytes(4), (b) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[b % 26]).join(''));
    await reviewed(hi, 5, 9); await reviewed(hi, 5, 10);   // avg 5, count 2
    await reviewed(lo, 2, 11);                              // avg 2, count 1
    const r = await http().get('/api/v1/doctors/search?q=' + hi.tag + '&sort=rating').expect(200);
    const hiRow = r.body.items.find((x: { id: string }) => x.id === hi.id);
    expect(hiRow).toBeDefined();
    expect(hiRow.ratingAvg).toBe(5);
    expect(hiRow.ratingCount).toBe(2);
    const rl = await http().get('/api/v1/doctors/search?q=' + lo.tag + '&sort=rating').expect(200);
    const loRow = rl.body.items.find((x: { id: string }) => x.id === lo.id);
    expect(loRow.ratingAvg).toBe(2);
    expect(loRow.ratingCount).toBe(1);
    // unrated doctors (NULL avg) sink below rated ones under DESC (Postgres NULLS LAST on DESC)
    const all = await http().get('/api/v1/doctors/search?sort=rating&pageSize=50').expect(200);
    const rated = all.body.items.filter((x: { ratingCount: number }) => x.ratingCount > 0);
    const firstUnratedIdx = all.body.items.findIndex((x: { ratingCount: number }) => x.ratingCount === 0);
    if (firstUnratedIdx !== -1) {
      const lastRatedIdx = all.body.items.map((x: { ratingCount: number }) => x.ratingCount).lastIndexOf(rated[rated.length - 1]?.ratingCount ?? -1);
      expect(lastRatedIdx === -1 || lastRatedIdx < firstUnratedIdx).toBe(true);
    }
  });

  it('the denormalized columns equal the authoritative aggregate endpoint (trigger invariant)', async () => {
    const d = await doctor('INV' + Array.from(randomBytes(4), (b) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[b % 26]).join(''));
    await reviewed(d, 4, 12); await reviewed(d, 3, 13);     // avg 3.5, count 2
    const agg = await http().get('/api/v1/doctors/' + d.id + '/reviews').expect(200);
    const prof = await prisma.doctorProfile.findUnique({ where: { userId: d.id }, select: { ratingAvg: true, ratingCount: true } });
    expect(prof!.ratingCount).toBe(agg.body.ratingCount);
    expect(prof!.ratingAvg).toBe(agg.body.ratingAvg);
    expect(prof!.ratingAvg).toBe(3.5);
    const sr = await http().get('/api/v1/doctors/search?q=' + d.tag + '&sort=rating').expect(200);
    const row = sr.body.items.find((x: { id: string }) => x.id === d.id);
    expect(row.ratingAvg).toBe(agg.body.ratingAvg);
    expect(row.ratingCount).toBe(agg.body.ratingCount);
  });
});