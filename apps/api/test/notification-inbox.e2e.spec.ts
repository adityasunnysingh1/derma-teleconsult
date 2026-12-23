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

describe('Notification inbox FR-30/31 (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let secret: string;
  const http = () => request(app.getHttpServer());
  const bearer = (t: string) => ({ Authorization: 'Bearer ' + t });
  const BASE = '/api/v1/notifications';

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
  const mk = (userId: string, template: string) =>
    prisma.notification.create({ data: { userId, channel: 'PUSH', template, payload: {} } });

  it('integration: a paid booking surfaces booking.confirmed.patient in the patient inbox', async () => {
    const p = await patient();
    const phone = newPhone();
    await http().post('/api/v1/auth/otp/request').send({ phone }).expect(200);
    const v = await http().post('/api/v1/auth/otp/verify').send({ phone, code: DEV_CODE }).expect(200);
    const dr = await http().post('/api/v1/doctors/register').send({ registrationToken: v.body.registrationToken, ...doctorPayload() }).expect(201);
    const did = dr.body.user.id as string;
    const a = await createAdmin(prisma);
    const l = await http().post('/api/v1/admin/auth/login').send({ email: a.email, password: ADMIN_PASSWORD }).expect(200);
    const h = bearer(l.body.accessToken);
    await http().post('/api/v1/admin/doctors/' + did + '/review').set(h).expect(200);
    await http().post('/api/v1/admin/doctors/' + did + '/approve').set(h).expect(200);
    await http().put('/api/v1/doctors/me/fees').set(bearer(dr.body.accessToken as string)).send({ fees: [{ mode: 'CHAT', amountPaise: 99900 }] }).expect(200);
    const date = istDateStrOffset(20);
    await http().post('/api/v1/doctors/me/availability/rules').set(bearer(dr.body.accessToken as string)).send({ dayOfWeek: istDayOfWeek(date), startMinute: 600, endMinute: 720, slotMinutes: 30, breaks: [] }).expect(201);
    const hold = await http().post('/api/v1/appointments/hold').set(bearer(p.token)).send({ doctorId: did, startsAt: istInstant(date, 600).toISOString(), consultationType: 'CHAT' }).expect(201);
    const o = await http().post('/api/v1/appointments/' + hold.body.id + '/payment-order').set(bearer(p.token)).send({}).expect(201);
    const body = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_' + randomBytes(6).toString('hex'), order_id: o.body.providerOrderId, status: 'captured', amount: o.body.amountPaise } } } });
    await http().post('/api/v1/webhooks/payment').set('Content-Type', 'application/json').set('x-razorpay-signature', createHmac('sha256', secret).update(Buffer.from(body)).digest('hex')).send(body).expect(200);
    const inbox = await http().get(BASE + '/me').set(bearer(p.token)).expect(200);
    expect(inbox.body.items.some((x: { template: string }) => x.template === 'booking.confirmed.patient')).toBe(true);
    expect(inbox.body.unread).toBeGreaterThanOrEqual(1);
  });

  it('the inbox is scoped to the caller', async () => {
    const a = await patient(); const b = await patient();
    const n = await mk(a.id, 'inbox.scope.a');
    const la = await http().get(BASE + '/me').set(bearer(a.token)).expect(200);
    expect(la.body.items.some((x: { id: string }) => x.id === n.id)).toBe(true);
    const lb = await http().get(BASE + '/me').set(bearer(b.token)).expect(200);
    expect(lb.body.items.some((x: { id: string }) => x.id === n.id)).toBe(false);
  });

  it('unreadOnly filters out read rows', async () => {
    const p = await patient();
    const n1 = await mk(p.id, 'inbox.unread.one');
    const n2 = await mk(p.id, 'inbox.unread.two');
    await http().patch(BASE + '/' + n1.id + '/read').set(bearer(p.token)).expect(200);
    const un = await http().get(BASE + '/me?unreadOnly=true').set(bearer(p.token)).expect(200);
    expect(un.body.items.some((x: { id: string }) => x.id === n1.id)).toBe(false);
    expect(un.body.items.some((x: { id: string }) => x.id === n2.id)).toBe(true);
    const all = await http().get(BASE + '/me').set(bearer(p.token)).expect(200);
    expect(all.body.items.some((x: { id: string }) => x.id === n1.id)).toBe(true);
  });

  it('markRead is idempotent and keeps the original timestamp', async () => {
    const p = await patient();
    const n = await mk(p.id, 'inbox.read.idem');
    const first = await http().patch(BASE + '/' + n.id + '/read').set(bearer(p.token)).expect(200);
    expect(first.body.alreadyRead).toBe(false);
    const second = await http().patch(BASE + '/' + n.id + '/read').set(bearer(p.token)).expect(200);
    expect(second.body.alreadyRead).toBe(true);
    expect(second.body.readAt).toBe(first.body.readAt);
  });

  it('markRead on another user notification is 404 and changes nothing', async () => {
    const a = await patient(); const b = await patient();
    const n = await mk(a.id, 'inbox.read.other');
    await http().patch(BASE + '/' + n.id + '/read').set(bearer(b.token)).expect(404);
    const row = await prisma.notification.findUnique({ where: { id: n.id } });
    expect(row!.readAt).toBeNull();
  });

  it('read-all marks every own unread row and zeroes the unread count', async () => {
    const p = await patient();
    await mk(p.id, 'inbox.all.one'); await mk(p.id, 'inbox.all.two');
    const res = await http().post(BASE + '/me/read-all').set(bearer(p.token)).expect(200);
    expect(res.body.updated).toBeGreaterThanOrEqual(2);
    const c = await http().get(BASE + '/me/unread-count').set(bearer(p.token)).expect(200);
    expect(c.body.unread).toBe(0);
  });

  it('anonymous is denied on every inbox route', async () => {
    await http().get(BASE + '/me').expect(401);
    await http().get(BASE + '/me/unread-count').expect(401);
    await http().post(BASE + '/me/read-all').expect(401);
  });

  it('validation: pageSize out of range is rejected', async () => {
    const p = await patient();
    await http().get(BASE + '/me?pageSize=999').set(bearer(p.token)).expect(400);
    await http().get(BASE + '/me?unreadOnly=maybe').set(bearer(p.token)).expect(400);
  });
});