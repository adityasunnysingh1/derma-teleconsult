import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { ADMIN_PASSWORD, createAdmin, DEV_CODE, newPhone, patientProfile } from './helpers';

describe('Admin reports B19 API (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());
  const bearer = (t: string) => ({ Authorization: 'Bearer ' + t });
  const BASE = '/api/v1/admin/reports';
  const from = '2026-01-01T00:00:00.000Z';
  const to = '2026-01-02T00:00:00.000Z';

  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ThrottlerGuard)
      .useValue({ canActivate: () => true })
      .compile();

    app = mod.createNestApplication();
    app.setGlobalPrefix('api/v1', { exclude: ['health'] });
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    if (app) await app.close();
  });

  async function adminHdr() {
    const admin = await createAdmin(prisma);
    const login = await http()
      .post('/api/v1/admin/auth/login')
      .send({ email: admin.email, password: ADMIN_PASSWORD })
      .expect(200);

    return { admin, h: bearer(login.body.accessToken) };
  }

  async function patientHdr() {
    const phone = newPhone();
    await http().post('/api/v1/auth/otp/request').send({ phone }).expect(200);
    const v = await http().post('/api/v1/auth/otp/verify').send({ phone, code: DEV_CODE }).expect(200);
    const r = await http()
      .post('/api/v1/auth/register')
      .send({ registrationToken: v.body.registrationToken, ...patientProfile })
      .expect(201);

    return bearer(r.body.accessToken);
  }

  const createPayload = (overrides: Record<string, unknown> = {}) => ({
    kind: 'ADMIN_ANALYTICS',
    fromDate: from,
    toDate: to,
    ...overrides,
  });

  it('admin can create, read, list, and audit a report', async () => {
    const { admin, h } = await adminHdr();

    const created = await http().post(BASE).set(h).send(createPayload()).expect(201);
    expect(created.body.status).toBe('PENDING');
    expect(created.body.requestedById).toBe(admin.id);

    const got = await http().get(BASE + '/' + created.body.id).set(h).expect(200);
    expect(got.body.id).toBe(created.body.id);

    const list = await http().get(BASE + '?status=PENDING&kind=ADMIN_ANALYTICS').set(h).expect(200);
    expect(list.body.items.some((x: { id: string }) => x.id === created.body.id)).toBe(true);

    expect(
      await prisma.auditLog.findFirst({
        where: { action: 'admin.report_create', resourceId: created.body.id },
      }),
    ).not.toBeNull();

    expect(
      await prisma.auditLog.findFirst({
        where: { action: 'admin.report_read', resourceId: created.body.id, actorId: admin.id },
      }),
    ).not.toBeNull();
  });

  it('lifecycle transitions are enforced and audited', async () => {
    const { h } = await adminHdr();

    const c = await http().post(BASE).set(h).send(createPayload()).expect(201);

    await http().post(BASE + '/' + c.body.id + '/complete').set(h).send({}).expect(409);

    const started = await http().post(BASE + '/' + c.body.id + '/start').set(h).expect(200);
    expect(started.body.status).toBe('RUNNING');

    const completed = await http()
      .post(BASE + '/' + c.body.id + '/complete')
      .set(h)
      .send({ rowCount: 12, fileKey: 'reports/done.csv' })
      .expect(200);

    expect(completed.body.status).toBe('COMPLETED');
    expect(completed.body.rowCount).toBe(12);
    expect(completed.body.fileKey).toBe('reports/done.csv');
    expect(completed.body.completedAt).not.toBeNull();

    await http().post(BASE + '/' + c.body.id + '/start').set(h).expect(409);

    expect(
      await prisma.auditLog.findFirst({
        where: { action: 'admin.report_completed', resourceId: c.body.id },
      }),
    ).not.toBeNull();
  });

  it('fail transitions store error and terminal state', async () => {
    const { h } = await adminHdr();

    const c = await http().post(BASE).set(h).send(createPayload()).expect(201);
    await http().post(BASE + '/' + c.body.id + '/start').set(h).expect(200);

    const failed = await http()
      .post(BASE + '/' + c.body.id + '/fail')
      .set(h)
      .send({ error: 'generator exploded' })
      .expect(200);

    expect(failed.body.status).toBe('FAILED');
    expect(failed.body.error).toBe('generator exploded');

    await http().post(BASE + '/' + c.body.id + '/complete').set(h).send({}).expect(409);
  });

  it('authorization: anonymous and patient denied', async () => {
    await http().post(BASE).send(createPayload()).expect(401);
    await http().get(BASE).expect(401);

    const ph = await patientHdr();
    await http().post(BASE).set(ph).send(createPayload()).expect(403);
    await http().get(BASE).set(ph).expect(403);
  });

  it('validation rejects bad ranges, unknown fields, and out-of-range pagination', async () => {
    const { h } = await adminHdr();

    await http().post(BASE).set(h).send({ kind: 'ADMIN_ANALYTICS', fromDate: to, toDate: from }).expect(400);
    await http().post(BASE).set(h).send({ ...createPayload(), surprise: true }).expect(400);
    await http().get(BASE + '?pageSize=999').set(h).expect(400);
    await http().get(BASE + '?status=BOGUS').set(h).expect(400);
  });
});
