import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { createHmac, randomBytes } from 'node:crypto';
import sharp from 'sharp';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { istDateStrOffset, istDayOfWeek, istInstant } from '../src/common/time';
import { PrismaService } from '../src/prisma/prisma.service';
import { ADMIN_PASSWORD, createAdmin, DEV_CODE, doctorPayload, newPhone, patientProfile } from './helpers';

describe('Consultation chat + history FR-16/20/26 (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let secret: string;
  const http = () => request(app.getHttpServer());
  const bearer = (t: string) => ({ Authorization: 'Bearer ' + t });

  beforeAll(async () => {
    process.env.STORAGE_DRIVER = 'local';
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
  async function booked() {
    const p = await patient(); const d = await doctor();
    await http().put('/api/v1/doctors/me/fees').set(bearer(d.token)).send({ fees: [{ mode: 'CHAT', amountPaise: 99900 }] }).expect(200);
    const date = istDateStrOffset(4);
    await http().post('/api/v1/doctors/me/availability/rules').set(bearer(d.token)).send({ dayOfWeek: istDayOfWeek(date), startMinute: 600, endMinute: 720, slotMinutes: 30, breaks: [] }).expect(201);
    const hold = await http().post('/api/v1/appointments/hold').set(bearer(p.token)).send({ doctorId: d.id, startsAt: istInstant(date, 600).toISOString(), consultationType: 'CHAT' }).expect(201);
    const o = await http().post('/api/v1/appointments/' + hold.body.id + '/payment-order').set(bearer(p.token)).send({}).expect(201);
    const body = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_' + randomBytes(6).toString('hex'), order_id: o.body.providerOrderId, status: 'captured', amount: o.body.amountPaise } } } });
    await http().post('/api/v1/webhooks/payment').set('Content-Type', 'application/json').set('x-razorpay-signature', createHmac('sha256', secret).update(Buffer.from(body)).digest('hex')).send(body).expect(200);
    await http().post('/api/v1/doctors/consultations/' + hold.body.id + '/accept').set(bearer(d.token)).expect(200);
    const c = await prisma.consultation.findUnique({ where: { appointmentId: hold.body.id } });
    return { p, d, appointmentId: hold.body.id as string, cid: c!.id };
  }
  const jpeg = () => sharp({ create: { width: 900, height: 700, channels: 3, background: { r: 120, g: 90, b: 80 } } }).jpeg().toBuffer();

  it('FR-16: both parties send text; list is ordered; audited', async () => {
    const { p, d, cid } = await booked();
    await http().post('/api/v1/consultations/' + cid + '/messages').set(bearer(p.token)).send({ text: 'Itchy rash on forearm' }).expect(201);
    await http().post('/api/v1/consultations/' + cid + '/messages').set(bearer(d.token)).send({ text: 'How long has it been present?' }).expect(201);
    const list = await http().get('/api/v1/consultations/' + cid + '/messages').set(bearer(p.token)).expect(200);
    expect(list.body.items).toHaveLength(2);
    expect(list.body.items[0].senderRole).toBe('PATIENT');
    expect(list.body.chatOpen).toBe(true);
    expect(await prisma.auditLog.findFirst({ where: { action: 'chat.message_sent', resourceId: cid } })).not.toBeNull();
    expect(await prisma.notification.findFirst({ where: { userId: d.id, template: 'chat.message.doctor' } })).not.toBeNull();
  });

  it('BR-02: non-participants (other patient, other doctor, admin) are denied', async () => {
    const { cid } = await booked();
    const other = await patient(); const stranger = await doctor();
    await http().get('/api/v1/consultations/' + cid + '/messages').set(bearer(other.token)).expect(403);
    await http().post('/api/v1/consultations/' + cid + '/messages').set(bearer(stranger.token)).send({ text: 'x' }).expect(403);
    const a = await createAdmin(prisma);
    const l = await http().post('/api/v1/admin/auth/login').send({ email: a.email, password: ADMIN_PASSWORD }).expect(200);
    await http().get('/api/v1/consultations/' + cid + '/messages').set(bearer(l.body.accessToken)).expect(403);
    await http().get('/api/v1/consultations/' + cid + '/messages').expect(401);
  });

  it('FR-20: chat closes when the consultation completes', async () => {
    const { p, d, cid, appointmentId } = await booked();
    await http().post('/api/v1/doctors/consultations/' + appointmentId + '/start').set(bearer(d.token)).expect(200);
    await http().post('/api/v1/doctors/consultations/' + appointmentId + '/complete').set(bearer(d.token)).expect(200);
    const res = await http().post('/api/v1/consultations/' + cid + '/messages').set(bearer(p.token)).send({ text: 'after close' }).expect(409);
    expect(res.body.code).toBe('CHAT_CLOSED');
    const list = await http().get('/api/v1/consultations/' + cid + '/messages').set(bearer(p.token)).expect(200);
    expect(list.body.chatOpen).toBe(false);
  });

  it('FR-16: image attachment is processed, access-scoped, and audited', async () => {
    const { p, d, cid } = await booked();
    const up = await http().post('/api/v1/consultations/' + cid + '/attachments').set(bearer(p.token)).attach('file', await jpeg(), { filename: 'a.jpg', contentType: 'image/jpeg' }).expect(201);
    expect(up.body.kind).toBe('IMAGE');
    const url = '/api/v1/chat/attachments/' + up.body.attachmentId + '/content';
    const ok = await http().get(url).set(bearer(d.token)).expect(200);
    expect(ok.headers['content-type']).toContain('image/jpeg');
    expect(ok.headers['cache-control']).toContain('no-store');
    const meta = await sharp(Buffer.from(ok.body)).metadata();
    expect(meta.width).toBe(900);
    const other = await patient();
    await http().get(url).set(bearer(other.token)).expect(403);
    expect(await prisma.auditLog.findFirst({ where: { action: 'chat.attachment_read', resourceId: cid } })).not.toBeNull();
  });

  it('FR-16: PDF accepted; disguised non-PDF rejected', async () => {
    const { p, cid } = await booked();
    const pdf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n' + 'x'.repeat(2000));
    const up = await http().post('/api/v1/consultations/' + cid + '/attachments').set(bearer(p.token)).attach('file', pdf, { filename: 'r.pdf', contentType: 'application/pdf' }).expect(201);
    expect(up.body.kind).toBe('DOCUMENT');
    const fake = Buffer.from('not a pdf at all '.repeat(200));
    const bad = await http().post('/api/v1/consultations/' + cid + '/attachments').set(bearer(p.token)).attach('file', fake, { filename: 'r.pdf', contentType: 'application/pdf' }).expect(415);
    expect(bad.body.code).toBe('UNSUPPORTED_ATTACHMENT');
  });

  it('FR-20: doctor requests images; patient cannot; patient notified', async () => {
    const { p, d, cid } = await booked();
    const r = await http().post('/api/v1/consultations/' + cid + '/request-images').set(bearer(d.token)).send({ note: 'Need a close-up in daylight' }).expect(201);
    expect(r.body.kind).toBe('IMAGE_REQUEST');
    await http().post('/api/v1/consultations/' + cid + '/request-images').set(bearer(p.token)).send({}).expect(403);
    expect(await prisma.notification.findFirst({ where: { userId: p.id, template: 'chat.images_requested.patient' } })).not.toBeNull();
  });

  it('chat messages are append-only at the DB', async () => {
    const { p, cid } = await booked();
    const m = await http().post('/api/v1/consultations/' + cid + '/messages').set(bearer(p.token)).send({ text: 'immutable' }).expect(201);
    await expect(prisma.chatMessage.update({ where: { id: m.body.id }, data: { body: 'tampered' } })).rejects.toThrow();
    await expect(prisma.chatMessage.delete({ where: { id: m.body.id } })).rejects.toThrow();
  });

  it('FR-26: history is scoped per role and counts prescriptions', async () => {
    const { p, d, cid, appointmentId } = await booked();
    await http().post('/api/v1/doctors/consultations/' + appointmentId + '/start').set(bearer(d.token)).expect(200);
    await http().post('/api/v1/doctors/consultations/' + appointmentId + '/prescription').set(bearer(d.token)).send({ medicines: [{ name: 'Emollient', dosage: 'apply', frequency: 'twice daily' }] }).expect(201);
    await http().post('/api/v1/doctors/consultations/' + appointmentId + '/complete').set(bearer(d.token)).expect(200);
    const ph = await http().get('/api/v1/consultations/history').set(bearer(p.token)).expect(200);
    const mine = ph.body.items.find((x: { consultationId: string }) => x.consultationId === cid);
    expect(mine).toBeDefined();
    expect(mine.prescriptionCount).toBe(1);
    expect(mine.status).toBe('COMPLETED');
    const dh = await http().get('/api/v1/consultations/history').set(bearer(d.token)).expect(200);
    const dmine = dh.body.items.find((x: { consultationId: string }) => x.consultationId === cid);
    expect(dmine.patientName).toBeTruthy();
    const stranger = await patient();
    const sh = await http().get('/api/v1/consultations/history').set(bearer(stranger.token)).expect(200);
    expect(sh.body.items.some((x: { consultationId: string }) => x.consultationId === cid)).toBe(false);
  });
});