import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { AppointmentsService } from '../src/appointments/appointments.service';
import { istDateStrOffset, istDayOfWeek, istInstant } from '../src/common/time';
import { PrismaService } from '../src/prisma/prisma.service';
import { ADMIN_PASSWORD, createAdmin, DEV_CODE, doctorPayload, newPhone } from './helpers';

describe('BR-06 overlapping-appointment prevention (race)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let appointments: AppointmentsService;
  let jwt: JwtService;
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
    appointments = app.get(AppointmentsService);
    jwt = app.get(JwtService);
  });

  afterAll(async () => {
    if (app) await app.close();
  });

  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

  async function approvedDoctorWithRule(dateOffset: number, startMinute: number, endMinute: number) {
    const phone = newPhone();
    await http().post('/api/v1/auth/otp/request').send({ phone }).expect(200);
    const v = await http().post('/api/v1/auth/otp/verify').send({ phone, code: DEV_CODE }).expect(200);
    const reg = await http()
      .post('/api/v1/doctors/register')
      .send({ registrationToken: v.body.registrationToken, ...doctorPayload() })
      .expect(201);
    const id = reg.body.user.id as string;
    const token = reg.body.accessToken as string;

    const admin = await createAdmin(prisma);
    const login = await http()
      .post('/api/v1/admin/auth/login')
      .send({ email: admin.email, password: ADMIN_PASSWORD })
      .expect(200);
    const h = bearer(login.body.accessToken);
    await http().post(`/api/v1/admin/doctors/${id}/review`).set(h).expect(200);
    await http().post(`/api/v1/admin/doctors/${id}/approve`).set(h).expect(200);
    await http().put(`/api/v1/doctors/me/fees`).set(bearer(token)).send({ fees: [{ mode: 'CHAT', amountPaise: 50000 }] }).expect(200);

    const date = istDateStrOffset(dateOffset);
    await http()
      .post('/api/v1/doctors/me/availability/rules')
      .set(bearer(token))
      .send({ dayOfWeek: istDayOfWeek(date), startMinute, endMinute, slotMinutes: 30, breaks: [] })
      .expect(201);
    return { id, date };
  }

  async function makePatients(n: number) {
    const ids: string[] = [];
    for (let i = 0; i < n; i++) {
      const p = await prisma.user.create({ data: { phone: newPhone(), role: 'PATIENT' } });
      ids.push(p.id);
    }
    return ids;
  }

  it('service-level: 20 concurrent reservations for one slot -> exactly 1 winner', async () => {
    const doc = await approvedDoctorWithRule(21, 600, 630);
    const patients = await makePatients(20);
    const startsAt = istInstant(doc.date, 600);
    const endsAt = istInstant(doc.date, 630);

    const results = await Promise.allSettled(
      patients.map((patientId) =>
        appointments.reserve({ doctorId: doc.id, patientId, startsAt, endsAt, consultationType: 'CHAT' }),
      ),
    );
    const won = results.filter((r) => r.status === 'fulfilled');
    const lost = results.filter((r) => r.status === 'rejected');
    expect(won).toHaveLength(1);
    expect(lost).toHaveLength(19);
    for (const r of lost) {
      expect((r as PromiseRejectedResult).reason.response.code).toBe('SLOT_TAKEN');
    }
    const held = await prisma.appointment.count({ where: { doctorId: doc.id, status: 'HELD' } });
    expect(held).toBe(1);
  });

  it('adjacent slots are allowed; partial overlap is rejected; release frees the slot', async () => {
    const doc = await approvedDoctorWithRule(22, 600, 720);
    const [p1, p2, p3] = await makePatients(3);

    const first = await appointments.reserve({
      doctorId: doc.id, patientId: p1!, startsAt: istInstant(doc.date, 600), endsAt: istInstant(doc.date, 630), consultationType: 'CHAT',
    });
    // Adjacent (ends where the next begins) must succeed: half-open range [).
    await appointments.reserve({
      doctorId: doc.id, patientId: p2!, startsAt: istInstant(doc.date, 630), endsAt: istInstant(doc.date, 660), consultationType: 'CHAT',
    });
    // Partial overlap with the first must fail.
    await expect(
      appointments.reserve({
        doctorId: doc.id, patientId: p3!, startsAt: istInstant(doc.date, 615), endsAt: istInstant(doc.date, 645), consultationType: 'CHAT',
      }),
    ).rejects.toMatchObject({ response: { code: 'SLOT_TAKEN' } });

    // Release the first hold, then the same slot becomes bookable again.
    await appointments.release(first.id, p1!);
    await appointments.reserve({
      doctorId: doc.id, patientId: p3!, startsAt: istInstant(doc.date, 600), endsAt: istInstant(doc.date, 630), consultationType: 'CHAT',
    });
  });

  it('HTTP-level: 20 concurrent POST /appointments/hold -> 1x201, 19x409; slot then unavailable', async () => {
    const doc = await approvedDoctorWithRule(23, 600, 630);
    const patients = await makePatients(20);
    const tokens = await Promise.all(
      patients.map((id) => jwt.signAsync({ sub: id, role: 'PATIENT', typ: 'access' })),
    );
    const startsAt = istInstant(doc.date, 600).toISOString();

    const responses = await Promise.all(
      tokens.map((token) =>
        http()
          .post('/api/v1/appointments/hold')
          .set(bearer(token))
          .send({ doctorId: doc.id, startsAt, consultationType: 'CHAT' }),
      ),
    );
    const created = responses.filter((r) => r.status === 201);
    const taken = responses.filter((r) => r.status === 409);
    expect(created).toHaveLength(1);
    expect(taken).toHaveLength(19);
    // Losers are 409 either from the pre-check (SLOT_UNAVAILABLE) or the DB race (SLOT_TAKEN).
    // Both are correct; the invariant is exactly one winner and no duplicate hold.
    for (const r of taken) expect(['SLOT_TAKEN', 'SLOT_UNAVAILABLE']).toContain(r.body.code);
    const heldRows = await prisma.appointment.count({ where: { doctorId: doc.id, startsAt: new Date(startsAt), status: 'HELD' } });
    expect(heldRows).toBe(1);

    const slots = await http().get(`/api/v1/doctors/${doc.id}/slots?date=${doc.date}`).expect(200);
    const day = slots.body.days.find((d: { date: string }) => d.date === doc.date);
    const slot = day.slots.find((s: { startsAt: string }) => s.startsAt === startsAt);
    expect(slot.available).toBe(false);
  });
});