import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { istDateStrOffset, istDayOfWeek, istInstant } from '../src/common/time';
import { PrismaService } from '../src/prisma/prisma.service';
import { ADMIN_PASSWORD, createAdmin, DEV_CODE, doctorPayload, newPhone } from './helpers';

describe('Availability FR-34/35 (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ThrottlerGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1', { exclude: ['health'] });
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    if (app) await app.close();
  });

  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

  async function registerDoctor() {
    const phone = newPhone();
    await http().post('/api/v1/auth/otp/request').send({ phone }).expect(200);
    const v = await http().post('/api/v1/auth/otp/verify').send({ phone, code: DEV_CODE }).expect(200);
    const res = await http()
      .post('/api/v1/doctors/register')
      .send({ registrationToken: v.body.registrationToken, ...doctorPayload() })
      .expect(201);
    return { id: res.body.user.id as string, token: res.body.accessToken as string };
  }

  async function approveDoctor(id: string) {
    const admin = await createAdmin(prisma);
    const login = await http()
      .post('/api/v1/admin/auth/login')
      .send({ email: admin.email, password: ADMIN_PASSWORD })
      .expect(200);
    const h = bearer(login.body.accessToken);
    await http().post(`/api/v1/admin/doctors/${id}/review`).set(h).expect(200);
    await http().post(`/api/v1/admin/doctors/${id}/approve`).set(h).expect(200);
  }

  async function approvedDoctor() {
    const doc = await registerDoctor();
    await approveDoctor(doc.id);
    return doc;
  }

  it('creates and lists rules; rejects invalid and overlapping rules', async () => {
    const doc = await approvedDoctor();
    const h = bearer(doc.token);
    const ok = await http()
      .post('/api/v1/doctors/me/availability/rules')
      .set(h)
      .send({ dayOfWeek: 1, startMinute: 600, endMinute: 720, slotMinutes: 30, breaks: [] })
      .expect(201);
    expect(ok.body.dayOfWeek).toBe(1);
    const list = await http().get('/api/v1/doctors/me/availability/rules').set(h).expect(200);
    expect(list.body).toHaveLength(1);
    await http()
      .post('/api/v1/doctors/me/availability/rules')
      .set(h)
      .send({ dayOfWeek: 2, startMinute: 720, endMinute: 600 })
      .expect(400);
    const overlap = await http()
      .post('/api/v1/doctors/me/availability/rules')
      .set(h)
      .send({ dayOfWeek: 1, startMinute: 660, endMinute: 780 })
      .expect(400);
    expect(overlap.body.code).toBe('RULE_OVERLAP');
  });

  it('only approved doctors can set fees; fees are retrievable', async () => {
    const pending = await registerDoctor();
    const denied = await http()
      .put('/api/v1/doctors/me/fees')
      .set(bearer(pending.token))
      .send({ fees: [{ mode: 'CHAT', amountPaise: 50000 }] })
      .expect(403);
    expect(denied.body.code).toBe('DOCTOR_NOT_VERIFIED');

    const doc = await approvedDoctor();
    await http()
      .put('/api/v1/doctors/me/fees')
      .set(bearer(doc.token))
      .send({ fees: [{ mode: 'CHAT', amountPaise: 50000 }, { mode: 'VIDEO', amountPaise: 80000 }] })
      .expect(200);
    const fees = await http().get('/api/v1/doctors/me/fees').set(bearer(doc.token)).expect(200);
    expect(fees.body).toHaveLength(2);
  });

  it('generates slots minus breaks; holidays empty the day; past dates rejected', async () => {
    const doc = await approvedDoctor();
    const date = istDateStrOffset(7);
    const dow = istDayOfWeek(date);
    await http()
      .post('/api/v1/doctors/me/availability/rules')
      .set(bearer(doc.token))
      .send({ dayOfWeek: dow, startMinute: 600, endMinute: 720, slotMinutes: 30, breaks: [{ startMinute: 660, endMinute: 690 }] })
      .expect(201);

    const slots = await http().get(`/api/v1/doctors/${doc.id}/slots?date=${date}`).expect(200);
    const day = slots.body.days.find((d: { date: string }) => d.date === date);
    const starts = day.slots.map((s: { startsAt: string }) => s.startsAt);
    expect(starts).toContain(istInstant(date, 600).toISOString());
    expect(starts).toContain(istInstant(date, 630).toISOString());
    expect(starts).not.toContain(istInstant(date, 660).toISOString()); // break removed
    expect(starts).toContain(istInstant(date, 690).toISOString());

    await http()
      .post('/api/v1/doctors/me/availability/exceptions')
      .set(bearer(doc.token))
      .send({ date, kind: 'HOLIDAY' })
      .expect(200);
    const holiday = await http().get(`/api/v1/doctors/${doc.id}/slots?date=${date}`).expect(200);
    expect(holiday.body.days.find((d: { date: string }) => d.date === date).slots).toHaveLength(0);

    await http().get(`/api/v1/doctors/${doc.id}/slots?date=2020-01-01`).expect(400);
  });

  it('public catalog lists approved doctors and filters by mode; pending doctors hidden', async () => {
    const doc = await approvedDoctor();
    await http()
      .put('/api/v1/doctors/me/fees')
      .set(bearer(doc.token))
      .send({ fees: [{ mode: 'VIDEO', amountPaise: 80000 }] })
      .expect(200);
    const all = await http().get('/api/v1/doctors').expect(200);
    expect(all.body.items.some((d: { id: string }) => d.id === doc.id)).toBe(true);
    const video = await http().get('/api/v1/doctors?mode=VIDEO').expect(200);
    expect(video.body.items.some((d: { id: string }) => d.id === doc.id)).toBe(true);
    const chat = await http().get('/api/v1/doctors?mode=CHAT').expect(200);
    expect(chat.body.items.some((d: { id: string }) => d.id === doc.id)).toBe(false);

    const pending = await registerDoctor();
    const pendingSlots = await http().get(`/api/v1/doctors/${pending.id}/slots?date=${istDateStrOffset(3)}`).expect(200);
    expect(pendingSlots.body.days).toHaveLength(0);
  });

  it('RBAC: patients cannot manage availability; anonymous denied', async () => {
    const phone = newPhone();
    await http().post('/api/v1/auth/otp/request').send({ phone }).expect(200);
    const v = await http().post('/api/v1/auth/otp/verify').send({ phone, code: DEV_CODE }).expect(200);
    const patient = await http()
      .post('/api/v1/auth/register')
      .send({ registrationToken: v.body.registrationToken, name: 'Test Patient', dob: '1996-05-10', gender: 'FEMALE', preferredLanguage: 'en' })
      .expect(201);
    await http()
      .post('/api/v1/doctors/me/availability/rules')
      .set(bearer(patient.body.accessToken))
      .send({ dayOfWeek: 1, startMinute: 600, endMinute: 720 })
      .expect(403);
    await http().post('/api/v1/doctors/me/availability/rules').send({ dayOfWeek: 1, startMinute: 600, endMinute: 720 }).expect(401);
  });
});