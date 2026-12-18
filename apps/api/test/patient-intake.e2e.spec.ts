import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildQuestionnaire } from '@derma/contracts';
import type { SkinConcernValue } from '@derma/contracts';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { ADMIN_PASSWORD, createAdmin, DEV_CODE, doctorPayload, newPhone, patientProfile } from './helpers';

function answersFor(concerns: SkinConcernValue[], overrides: Record<string, unknown> = {}) {
  const a: Record<string, unknown> = {};
  for (const q of buildQuestionnaire(concerns)) {
    if (!q.required) continue;
    if (q.type === 'int') a[q.key] = q.min ?? 0;
    else if (q.type === 'bool') a[q.key] = false;
    else if (q.type === 'enum') a[q.key] = q.options![0];
    else a[q.key] = 'none';
  }
  return { ...a, ...overrides };
}

describe('Patient intake FR-03/04/05/07 + BR-02/BR-07 (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());
  const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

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

  async function registerPatient() {
    const phone = newPhone();
    await http().post('/api/v1/auth/otp/request').send({ phone }).expect(200);
    const v = await http().post('/api/v1/auth/otp/verify').send({ phone, code: DEV_CODE }).expect(200);
    const res = await http()
      .post('/api/v1/auth/register')
      .send({ registrationToken: v.body.registrationToken, ...patientProfile })
      .expect(201);
    return { id: res.body.user.id as string, token: res.body.accessToken as string };
  }

  async function doctorToken() {
    const phone = newPhone();
    await http().post('/api/v1/auth/otp/request').send({ phone }).expect(200);
    const v = await http().post('/api/v1/auth/otp/verify').send({ phone, code: DEV_CODE }).expect(200);
    const res = await http()
      .post('/api/v1/doctors/register')
      .send({ registrationToken: v.body.registrationToken, ...doctorPayload() })
      .expect(201);
    return res.body.accessToken as string;
  }

  async function adminToken() {
    const admin = await createAdmin(prisma);
    const res = await http()
      .post('/api/v1/admin/auth/login')
      .send({ email: admin.email, password: ADMIN_PASSWORD })
      .expect(200);
    return res.body.accessToken as string;
  }

  it('reads and updates the medical profile, and audits both', async () => {
    const p = await registerPatient();
    const before = await http().get('/api/v1/patients/me').set(bearer(p.token)).expect(200);
    expect(before.body.allergies).toEqual([]);
    const updated = await http()
      .patch('/api/v1/patients/me')
      .set(bearer(p.token))
      .send({
        allergies: ['Penicillin', 'Sulfa'],
        medications: ['Cetirizine 10mg'],
        dermatologicalHistory: 'Eczema since childhood',
        medicalHistory: 'Hypothyroidism',
        email: 'patient@test.derma',
      })
      .expect(200);
    expect(updated.body.allergies).toHaveLength(2);
    expect(updated.body.medicalHistory).toBe('Hypothyroidism');
    expect(updated.body.email).toBe('patient@test.derma');
    const read = await prisma.auditLog.findFirst({ where: { action: 'patient.profile_read', actorId: p.id } });
    const write = await prisma.auditLog.findFirst({ where: { action: 'patient.profile_updated', actorId: p.id } });
    expect(read).not.toBeNull();
    expect(write).not.toBeNull();
  });

  it('validates profile edits (future dob, short name, empty body)', async () => {
    const p = await registerPatient();
    await http().patch('/api/v1/patients/me').set(bearer(p.token)).send({ dob: '2999-01-01' }).expect(400);
    await http().patch('/api/v1/patients/me').set(bearer(p.token)).send({ name: 'X' }).expect(400);
    await http().patch('/api/v1/patients/me').set(bearer(p.token)).send({}).expect(400);
  });

  it('serves a versioned concern-specific questionnaire', async () => {
    const res = await http().get('/api/v1/assessments/questionnaire?concerns=ACNE,MOLE_SPOT').expect(200);
    expect(res.body.version).toBe(1);
    const keys = res.body.questions.map((q: { key: string }) => q.key);
    expect(keys).toContain('durationDays');
    expect(keys).toContain('severity');
    expect(keys).toContain('acneLocation');
    expect(keys).toContain('changing');
    expect(res.body.disclaimer).toBeTruthy();
    await http().get('/api/v1/assessments/questionnaire?concerns=NOT_A_CONCERN').expect(400);
  });

  it('creates a draft assessment and rejects invalid answers', async () => {
    const p = await registerPatient();
    const created = await http()
      .post('/api/v1/assessments')
      .set(bearer(p.token))
      .send({ concerns: ['ACNE'], answers: answersFor(['ACNE']) })
      .expect(201);
    expect(created.body.status).toBe('DRAFT');
    expect(created.body.questionnaireVersion).toBe(1);

    await http()
      .post('/api/v1/assessments')
      .set(bearer(p.token))
      .send({ concerns: ['ACNE'], answers: answersFor(['ACNE'], { severity: 11 }) })
      .expect(400);
    const missing = answersFor(['ACNE']);
    delete missing.durationDays;
    await http().post('/api/v1/assessments').set(bearer(p.token)).send({ concerns: ['ACNE'], answers: missing }).expect(400);
    await http()
      .post('/api/v1/assessments')
      .set(bearer(p.token))
      .send({ concerns: ['ACNE'], answers: answersFor(['ACNE'], { bogusKey: 'x' }) })
      .expect(400);
  });

  it('requires a description when OTHER is selected', async () => {
    const p = await registerPatient();
    const res = await http()
      .post('/api/v1/assessments')
      .set(bearer(p.token))
      .send({ concerns: ['OTHER'], answers: answersFor(['OTHER']) })
      .expect(400);
    expect(res.body.code).toBe('OTHER_CONCERN_REQUIRED');
    await http()
      .post('/api/v1/assessments')
      .set(bearer(p.token))
      .send({ concerns: ['OTHER'], otherConcern: 'Peeling skin on palms', answers: answersFor(['OTHER']) })
      .expect(201);
  });

  it('locks the assessment after submission', async () => {
    const p = await registerPatient();
    const a = await http()
      .post('/api/v1/assessments')
      .set(bearer(p.token))
      .send({ concerns: ['ITCHING'], answers: answersFor(['ITCHING']) })
      .expect(201);
    await http()
      .patch(`/api/v1/assessments/${a.body.id}`)
      .set(bearer(p.token))
      .send({ answers: answersFor(['ITCHING'], { severity: 5 }) })
      .expect(200);
    const submitted = await http().post(`/api/v1/assessments/${a.body.id}/submit`).set(bearer(p.token)).expect(200);
    expect(submitted.body.status).toBe('SUBMITTED');
    expect(submitted.body.submittedAt).toBeTruthy();
    expect(submitted.body.advice).toBe('PROCEED_TO_BOOKING');
    const locked = await http()
      .patch(`/api/v1/assessments/${a.body.id}`)
      .set(bearer(p.token))
      .send({ answers: answersFor(['ITCHING']) })
      .expect(409);
    expect(locked.body.code).toBe('ASSESSMENT_LOCKED');
    await http().post(`/api/v1/assessments/${a.body.id}/submit`).set(bearer(p.token)).expect(409);
  });

  it('flags a changing/bleeding mole for urgent in-person review (BR-08)', async () => {
    const p = await registerPatient();
    const a = await http()
      .post('/api/v1/assessments')
      .set(bearer(p.token))
      .send({ concerns: ['MOLE_SPOT'], answers: answersFor(['MOLE_SPOT'], { changing: true, bleeding: true }) })
      .expect(201);
    const res = await http().post(`/api/v1/assessments/${a.body.id}/submit`).set(bearer(p.token)).expect(200);
    expect(res.body.redFlags).toContain('MOLE_CHANGE_OR_BLEEDING');
    expect(res.body.advice).toBe('URGENT_IN_PERSON_REVIEW');
  });

  it('BR-02/BR-07: other patients, doctors and admins cannot read the record', async () => {
    const owner = await registerPatient();
    const a = await http()
      .post('/api/v1/assessments')
      .set(bearer(owner.token))
      .send({ concerns: ['RASH'], answers: answersFor(['RASH']) })
      .expect(201);
    const url = `/api/v1/assessments/${a.body.id}`;

    const other = await registerPatient();
    const denied = await http().get(url).set(bearer(other.token)).expect(403);
    expect(denied.body.code).toBe('MEDICAL_ACCESS_DENIED');
    await http().get(url).set(bearer(await doctorToken())).expect(403);
    await http().get(url).set(bearer(await adminToken())).expect(403);
    await http().get(url).expect(401);
    await http().get(url).set(bearer(owner.token)).expect(200);
  });

  it('lists only the caller own assessments', async () => {
    const p = await registerPatient();
    await http()
      .post('/api/v1/assessments')
      .set(bearer(p.token))
      .send({ concerns: ['DANDRUFF'], answers: answersFor(['DANDRUFF']) })
      .expect(201);
    const list = await http().get('/api/v1/assessments').set(bearer(p.token)).expect(200);
    expect(list.body.total).toBe(1);
    expect(list.body.items[0].patientId).toBe(p.id);
    const other = await registerPatient();
    const empty = await http().get('/api/v1/assessments').set(bearer(other.token)).expect(200);
    expect(empty.body.total).toBe(0);
  });

  it('serves image guidelines publicly (FR-07)', async () => {
    const res = await http().get('/api/v1/assessments/guidelines').expect(200);
    expect(res.body.tips.length).toBeGreaterThan(3);
    expect(res.body.privacy).toBeTruthy();
  });

  it('denies anonymous intake access and non-patient roles on patient routes', async () => {
    await http().get('/api/v1/assessments').expect(401);
    await http().get('/api/v1/patients/me').expect(401);
    await http().get('/api/v1/patients/me').set(bearer(await doctorToken())).expect(403);
  });
});