import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { ADMIN_PASSWORD, createAdmin, DEV_CODE, doctorPayload, newPhone, patientProfile } from './helpers';

describe('Doctor onboarding FR-32/33/39 + BR-01 (e2e)', () => {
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

  async function registrationTokenFor(phone: string) {
    await http().post('/api/v1/auth/otp/request').send({ phone }).expect(200);
    const v = await http().post('/api/v1/auth/otp/verify').send({ phone, code: DEV_CODE }).expect(200);
    expect(v.body.registrationRequired).toBe(true);
    return v.body.registrationToken as string;
  }

  async function registerDoctor(overrides: Record<string, unknown> = {}) {
    const phone = newPhone();
    const token = await registrationTokenFor(phone);
    const payload = doctorPayload(overrides);
    const res = await http()
      .post('/api/v1/doctors/register')
      .send({ registrationToken: token, ...payload })
      .expect(201);
    return { phone, payload, ...res.body };
  }

  async function adminToken() {
    const admin = await createAdmin(prisma);
    const res = await http()
      .post('/api/v1/admin/auth/login')
      .send({ email: admin.email, password: ADMIN_PASSWORD })
      .expect(200);
    return { id: admin.id, token: res.body.accessToken as string };
  }

  const asAdmin = (token: string) => ({ Authorization: `Bearer ${token}` });

  it('registers a doctor as PENDING with documents, not accepting', async () => {
    const reg = await registerDoctor();
    expect(reg.user.role).toBe('DOCTOR');
    expect(reg.doctor.verificationStatus).toBe('PENDING');
    expect(reg.doctor.isAccepting).toBe(false);
    expect(reg.doctor.documents).toHaveLength(1);
    const me = await http().get('/api/v1/doctors/me').set(asAdmin(reg.accessToken)).expect(200);
    expect(me.body.id).toBe(reg.user.id);
  });

  it('rejects a duplicate medical registration number', async () => {
    const first = await registerDoctor();
    const phone = newPhone();
    const token = await registrationTokenFor(phone);
    const res = await http()
      .post('/api/v1/doctors/register')
      .send({ registrationToken: token, ...doctorPayload({ registrationNumber: first.payload.registrationNumber }) })
      .expect(409);
    expect(res.body.code).toBe('REGISTRATION_NUMBER_EXISTS');
  });

  it('rejects doctor registration on a phone already used by a patient', async () => {
    const phone = newPhone();
    const token = await registrationTokenFor(phone);
    await http().post('/api/v1/auth/register').send({ registrationToken: token, ...patientProfile }).expect(201);
    const res = await http()
      .post('/api/v1/doctors/register')
      .send({ registrationToken: token, ...doctorPayload() })
      .expect(409);
    expect(res.body.code).toBe('ROLE_CONFLICT');
  });

  it('BR-01: unverified doctor cannot accept consultations', async () => {
    const reg = await registerDoctor();
    const res = await http()
      .post('/api/v1/doctors/me/accepting')
      .set(asAdmin(reg.accessToken))
      .send({ accepting: true })
      .expect(403);
    expect(res.body.code).toBe('DOCTOR_NOT_VERIFIED');
  });

  it('enforces the verification state machine and audits approvals', async () => {
    const reg = await registerDoctor();
    const admin = await adminToken();

    // Approve before review is an invalid transition.
    const early = await http()
      .post(`/api/v1/admin/doctors/${reg.user.id}/approve`)
      .set(asAdmin(admin.token))
      .expect(409);
    expect(early.body.code).toBe('INVALID_STATUS_TRANSITION');

    const reviewed = await http()
      .post(`/api/v1/admin/doctors/${reg.user.id}/review`)
      .set(asAdmin(admin.token))
      .expect(200);
    expect(reviewed.body.verificationStatus).toBe('UNDER_REVIEW');

    const approved = await http()
      .post(`/api/v1/admin/doctors/${reg.user.id}/approve`)
      .set(asAdmin(admin.token))
      .expect(200);
    expect(approved.body.verificationStatus).toBe('APPROVED');
    expect(approved.body.verifiedAt).toBeTruthy();

    // Now BR-01 is satisfied.
    const accepting = await http()
      .post('/api/v1/doctors/me/accepting')
      .set(asAdmin(reg.accessToken))
      .send({ accepting: true })
      .expect(200);
    expect(accepting.body.isAccepting).toBe(true);

    const audit = await prisma.auditLog.findFirst({
      where: { action: 'doctor.approved', actorId: admin.id, resourceId: reg.user.id },
    });
    expect(audit).not.toBeNull();
  });

  it('rejects with a note, and the doctor can resubmit', async () => {
    const reg = await registerDoctor();
    const admin = await adminToken();
    await http().post(`/api/v1/admin/doctors/${reg.user.id}/review`).set(asAdmin(admin.token)).expect(200);
    await http()
      .post(`/api/v1/admin/doctors/${reg.user.id}/reject`)
      .set(asAdmin(admin.token))
      .send({ note: 'bad' })
      .expect(400);
    const rejected = await http()
      .post(`/api/v1/admin/doctors/${reg.user.id}/reject`)
      .set(asAdmin(admin.token))
      .send({ note: 'Registration certificate unreadable' })
      .expect(200);
    expect(rejected.body.verificationStatus).toBe('REJECTED');
    expect(rejected.body.verificationNote).toContain('unreadable');
    const resub = await http()
      .post('/api/v1/doctors/me/resubmit')
      .set(asAdmin(reg.accessToken))
      .expect(200);
    expect(resub.body.verificationStatus).toBe('PENDING');
  });

  it('suspension stops acceptance and OTP login; reactivation restores the account', async () => {
    const reg = await registerDoctor();
    const admin = await adminToken();
    await http().post(`/api/v1/admin/doctors/${reg.user.id}/review`).set(asAdmin(admin.token)).expect(200);
    await http().post(`/api/v1/admin/doctors/${reg.user.id}/approve`).set(asAdmin(admin.token)).expect(200);
    await http().post('/api/v1/doctors/me/accepting').set(asAdmin(reg.accessToken)).send({ accepting: true }).expect(200);

    const suspended = await http()
      .post(`/api/v1/admin/doctors/${reg.user.id}/suspend`)
      .set(asAdmin(admin.token))
      .expect(200);
    expect(suspended.body.accountStatus).toBe('SUSPENDED');
    expect(suspended.body.isAccepting).toBe(false);

    const blocked = await http()
      .post('/api/v1/doctors/me/accepting')
      .set(asAdmin(reg.accessToken))
      .send({ accepting: true })
      .expect(403);
    expect(blocked.body.code).toBe('DOCTOR_SUSPENDED');

    await prisma.otpCode.updateMany({ where: { phone: reg.phone }, data: { createdAt: new Date(Date.now() - 60_000) } });
    await http().post('/api/v1/auth/otp/request').send({ phone: reg.phone }).expect(200);
    const otpLogin = await http().post('/api/v1/auth/otp/verify').send({ phone: reg.phone, code: DEV_CODE }).expect(403);
    expect(otpLogin.body.code).toBe('ACCOUNT_INACTIVE');

    const reactivated = await http()
      .post(`/api/v1/admin/doctors/${reg.user.id}/reactivate`)
      .set(asAdmin(admin.token))
      .expect(200);
    expect(reactivated.body.accountStatus).toBe('ACTIVE');
  });

  it('RBAC: doctor and patient tokens are denied on admin routes; patients denied on doctor routes', async () => {
    const reg = await registerDoctor();
    const admin = await adminToken();
    await http().get('/api/v1/admin/doctors').set(asAdmin(reg.accessToken)).expect(403);

    const phone = newPhone();
    const token = await registrationTokenFor(phone);
    const patient = await http()
      .post('/api/v1/auth/register')
      .send({ registrationToken: token, ...patientProfile })
      .expect(201);
    await http().get('/api/v1/doctors/me').set(asAdmin(patient.body.accessToken)).expect(403);

    const list = await http()
      .get('/api/v1/admin/doctors?status=PENDING&pageSize=50')
      .set(asAdmin(admin.token))
      .expect(200);
    expect(list.body.items.some((d: { id: string }) => d.id === reg.user.id)).toBe(true);
  });

  it('validates the doctor payload (documents required, experience bounded)', async () => {
    const phone = newPhone();
    const token = await registrationTokenFor(phone);
    await http()
      .post('/api/v1/doctors/register')
      .send({ registrationToken: token, ...doctorPayload({ documents: [] }) })
      .expect(400);
    await http()
      .post('/api/v1/doctors/register')
      .send({ registrationToken: token, ...doctorPayload({ experienceYears: 100 }) })
      .expect(400);
  });
});