import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { createHmac, randomBytes } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildQuestionnaire } from '@derma/contracts';
import type { SkinConcernValue } from '@derma/contracts';
import { AppModule } from '../src/app.module';
import { istDateStrOffset, istDayOfWeek, istInstant } from '../src/common/time';
import { PrismaService } from '../src/prisma/prisma.service';
import { ADMIN_PASSWORD, createAdmin, DEV_CODE, doctorPayload, newPhone, patientProfile } from './helpers';

describe('Consultation lifecycle + prescription (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let webhookSecret: string;
  const http = () => request(app.getHttpServer());
  const bearer = (t: string) => ({ Authorization: 'Bearer ' + t });

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ThrottlerGuard).useValue({ canActivate: () => true }).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    app.setGlobalPrefix('api/v1', { exclude: ['health'] });
    await app.init();
    prisma = app.get(PrismaService);
    webhookSecret = app.get(ConfigService).getOrThrow<string>('PAYMENT_WEBHOOK_SECRET');
  });
  afterAll(async () => { if (app) await app.close(); });

  const answersFor = (concerns: SkinConcernValue[]) => {
    const a: Record<string, unknown> = {};
    for (const q of buildQuestionnaire(concerns)) {
      if (!q.required) continue;
      a[q.key] = q.type === 'int' ? (q.min ?? 0) : q.type === 'bool' ? false : q.type === 'enum' ? q.options![0] : 'none';
    }
    return a;
  };

  async function registerPatient() {
    const phone = newPhone();
    await http().post('/api/v1/auth/otp/request').send({ phone }).expect(200);
    const v = await http().post('/api/v1/auth/otp/verify').send({ phone, code: DEV_CODE }).expect(200);
    const res = await http().post('/api/v1/auth/register').send({ registrationToken: v.body.registrationToken, ...patientProfile }).expect(201);
    return { id: res.body.user.id as string, token: res.body.accessToken as string };
  }

  async function approvedDoctor() {
    const phone = newPhone();
    await http().post('/api/v1/auth/otp/request').send({ phone }).expect(200);
    const v = await http().post('/api/v1/auth/otp/verify').send({ phone, code: DEV_CODE }).expect(200);
    const reg = await http().post('/api/v1/doctors/register').send({ registrationToken: v.body.registrationToken, ...doctorPayload() }).expect(201);
    const id = reg.body.user.id as string;
    const admin = await createAdmin(prisma);
    const login = await http().post('/api/v1/admin/auth/login').send({ email: admin.email, password: ADMIN_PASSWORD }).expect(200);
    const h = bearer(login.body.accessToken);
    await http().post('/api/v1/admin/doctors/' + id + '/review').set(h).expect(200);
    await http().post('/api/v1/admin/doctors/' + id + '/approve').set(h).expect(200);
    return { id, token: reg.body.accessToken as string };
  }

  async function paidAppointment() {
    const p = await registerPatient();
    const d = await approvedDoctor();
    await http().put('/api/v1/doctors/me/fees').set(bearer(d.token)).send({ fees: [{ mode: 'CHAT', amountPaise: 99900 }] }).expect(200);
    const date = istDateStrOffset(3);
    await http().post('/api/v1/doctors/me/availability/rules').set(bearer(d.token))
      .send({ dayOfWeek: istDayOfWeek(date), startMinute: 600, endMinute: 720, slotMinutes: 30, breaks: [] }).expect(201);
    const start = istInstant(date, 600);
    const hold = await http().post('/api/v1/appointments/hold').set(bearer(p.token))
      .send({ doctorId: d.id, startsAt: start.toISOString(), consultationType: 'CHAT' }).expect(201);
    const order = await http().post('/api/v1/appointments/' + hold.body.id + '/payment-order').set(bearer(p.token)).send({ method: 'UPI' }).expect(201);
    const body = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_' + randomBytes(6).toString('hex'), order_id: order.body.providerOrderId, status: 'captured', amount: order.body.amountPaise, method: 'upi' } } } });
    const sig = createHmac('sha256', webhookSecret).update(Buffer.from(body)).digest('hex');
    await http().post('/api/v1/webhooks/payment').set('Content-Type', 'application/json').set('x-razorpay-signature', sig).send(body).expect(200);
    const asmt = await http().post('/api/v1/assessments').set(bearer(p.token)).send({ concerns: ['ACNE'], answers: answersFor(['ACNE']) }).expect(201);
    await http().post('/api/v1/assessments/' + asmt.body.id + '/submit').set(bearer(p.token)).expect(200);
    await prisma.appointment.update({ where: { id: hold.body.id }, data: { assessmentId: asmt.body.id } });
    return { patient: p, doctor: d, appointmentId: hold.body.id as string };
  }

  it('FR-18 happy path BOOKED->ACCEPTED->SCHEDULED->IN_PROGRESS->COMPLETED, audited + notified', async () => {
    const { patient, doctor, appointmentId } = await paidAppointment();
    const base = '/api/v1/doctors/consultations/' + appointmentId;
    await http().post(base + '/accept').set(bearer(doctor.token)).expect(200);
    expect((await prisma.appointment.findUnique({ where: { id: appointmentId } }))!.status).toBe('ACCEPTED');
    await http().post(base + '/schedule').set(bearer(doctor.token)).expect(200);
    await http().post(base + '/start').set(bearer(doctor.token)).expect(200);
    expect((await prisma.consultation.findUnique({ where: { appointmentId } }))!.startedAt).not.toBeNull();
    await http().post(base + '/complete').set(bearer(doctor.token)).expect(200);
    expect((await prisma.appointment.findUnique({ where: { id: appointmentId } }))!.status).toBe('COMPLETED');
    for (const action of ['consultation.accepted', 'consultation.scheduled', 'consultation.started', 'consultation.completed']) {
      expect(await prisma.auditLog.findFirst({ where: { action, resourceId: appointmentId } })).not.toBeNull();
    }
    expect(await prisma.notification.findFirst({ where: { userId: patient.id, template: 'consultation.completed.patient' } })).not.toBeNull();
  });

  it('FR-18 guards: illegal transition, double accept, non-treating doctor; single consultation row', async () => {
    const { doctor, appointmentId } = await paidAppointment();
    const base = '/api/v1/doctors/consultations/' + appointmentId;
    await http().post(base + '/start').set(bearer(doctor.token)).expect(409);
    await http().post(base + '/accept').set(bearer(doctor.token)).expect(200);
    await http().post(base + '/accept').set(bearer(doctor.token)).expect(409);
    const other = await approvedDoctor();
    await http().post(base + '/schedule').set(bearer(other.token)).expect(403);
    expect(await prisma.consultation.count({ where: { appointmentId } })).toBe(1);
  });

  it('BR-04 + BR-02: before payment the doctor has no clinical access and no consultation exists', async () => {
    const p = await registerPatient();
    const d = await approvedDoctor();
    await http().put('/api/v1/doctors/me/fees').set(bearer(d.token)).send({ fees: [{ mode: 'CHAT', amountPaise: 99900 }] }).expect(200);
    const date = istDateStrOffset(3);
    await http().post('/api/v1/doctors/me/availability/rules').set(bearer(d.token)).send({ dayOfWeek: istDayOfWeek(date), startMinute: 600, endMinute: 720, slotMinutes: 30, breaks: [] }).expect(201);
    const hold = await http().post('/api/v1/appointments/hold').set(bearer(p.token)).send({ doctorId: d.id, startsAt: istInstant(date, 600).toISOString(), consultationType: 'CHAT' }).expect(201);
    await http().get('/api/v1/doctors/consultations/' + hold.body.id + '/case').set(bearer(d.token)).expect(403);
    expect(await prisma.consultation.findUnique({ where: { appointmentId: hold.body.id } })).toBeNull();
  });

  it('FR-19 + unlock regression: treating doctor reads case; unrelated doctor/admin/patient denied', async () => {
    const { patient, doctor, appointmentId } = await paidAppointment();
    await http().post('/api/v1/doctors/consultations/' + appointmentId + '/accept').set(bearer(doctor.token)).expect(200);
    const cs = await http().get('/api/v1/doctors/consultations/' + appointmentId + '/case').set(bearer(doctor.token)).expect(200);
    expect(cs.body.patient.id).toBe(patient.id);
    expect(cs.body.assessment.id).toBeDefined();
    for (const f of ['documents', 'verificationNote', 'passwordHash', 'earnings']) expect(cs.body).not.toHaveProperty(f);
    expect(await prisma.auditLog.findFirst({ where: { action: 'patient.case_read', resourceId: appointmentId, actorId: doctor.id } })).not.toBeNull();
    const stranger = await approvedDoctor();
    await http().get('/api/v1/doctors/consultations/' + appointmentId + '/case').set(bearer(stranger.token)).expect(403);
    const admin = await createAdmin(prisma);
    const al = await http().post('/api/v1/admin/auth/login').send({ email: admin.email, password: ADMIN_PASSWORD }).expect(200);
    await http().get('/api/v1/doctors/consultations/' + appointmentId + '/case').set(bearer(al.body.accessToken)).expect(403);
    const other = await registerPatient();
    await http().get('/api/v1/doctors/consultations/' + appointmentId + '/case').set(bearer(other.token)).expect(403);
  });

  it('FR-21 + BR-08: assessment recorded; in-person referral notifies patient', async () => {
    const { patient, doctor, appointmentId } = await paidAppointment();
    const base = '/api/v1/doctors/consultations/' + appointmentId;
    await http().post(base + '/accept').set(bearer(doctor.token)).expect(200);
    const res = await http().patch(base + '/assessment').set(bearer(doctor.token))
      .send({ diagnosis: 'Moderate acne vulgaris', severity: 6, recommendInPerson: true, inPersonReason: 'Possible scarring' }).expect(200);
    expect(res.body.consultation.diagnosis).toBe('Moderate acne vulgaris');
    expect(res.body.consultation.recommendInPerson).toBe(true);
    expect(await prisma.notification.findFirst({ where: { userId: patient.id, template: 'consultation.inperson.patient' } })).not.toBeNull();
  });

  it('FR-22/23 + BR-03: prescription bound to consultation + treating doctor; access scoped', async () => {
    const { patient, doctor, appointmentId } = await paidAppointment();
    const base = '/api/v1/doctors/consultations/' + appointmentId;
    await http().post(base + '/accept').set(bearer(doctor.token)).expect(200);
    const rx = await http().post(base + '/prescription').set(bearer(doctor.token))
      .send({ medicines: [{ name: 'Adapalene 0.1%', dosage: 'pea-sized', frequency: 'nightly' }], instructions: 'Apply to affected areas' }).expect(201);
    const cons = await prisma.consultation.findUnique({ where: { appointmentId } });
    expect(rx.body.consultationId).toBe(cons!.id);
    expect(rx.body.doctorId).toBe(doctor.id);
    await http().get('/api/v1/prescriptions/' + rx.body.id).set(bearer(patient.token)).expect(200);
    await http().get('/api/v1/prescriptions/' + rx.body.id).set(bearer(doctor.token)).expect(200);
    const stranger = await approvedDoctor();
    await http().get('/api/v1/prescriptions/' + rx.body.id).set(bearer(stranger.token)).expect(403);
    await http().post(base + '/prescription').set(bearer(stranger.token)).send({ medicines: [{ name: 'x', dosage: 'y', frequency: 'z' }] }).expect(403);
    expect(await prisma.notification.findFirst({ where: { userId: patient.id, template: 'prescription.ready.patient' } })).not.toBeNull();
  });

  it('BR-03 append-only: prescription and medicines immutable at the DB', async () => {
    const { doctor, appointmentId } = await paidAppointment();
    const base = '/api/v1/doctors/consultations/' + appointmentId;
    await http().post(base + '/accept').set(bearer(doctor.token)).expect(200);
    const rx = await http().post(base + '/prescription').set(bearer(doctor.token)).send({ medicines: [{ name: 'Clindamycin 1%', dosage: 'apply', frequency: 'twice daily' }] }).expect(201);
    await expect(prisma.prescription.update({ where: { id: rx.body.id }, data: { instructions: 'tampered' } })).rejects.toThrow();
    await expect(prisma.prescription.delete({ where: { id: rx.body.id } })).rejects.toThrow();
    await expect(prisma.prescriptionMedicine.update({ where: { id: rx.body.medicines[0].id }, data: { dosage: 'tampered' } })).rejects.toThrow();
  });

  it('patient cancels a not-yet-started consultation; audited + doctor notified; cannot re-accept', async () => {
    const { patient, doctor, appointmentId } = await paidAppointment();
    await http().post('/api/v1/doctors/consultations/' + appointmentId + '/accept').set(bearer(doctor.token)).expect(200);
    await http().post('/api/v1/appointments/' + appointmentId + '/cancel').set(bearer(patient.token)).send({ reason: 'conflict' }).expect(200);
    expect((await prisma.appointment.findUnique({ where: { id: appointmentId } }))!.status).toBe('CANCELLED');
    expect(await prisma.auditLog.findFirst({ where: { action: 'consultation.cancelled_by_patient', resourceId: appointmentId } })).not.toBeNull();
    expect(await prisma.notification.findFirst({ where: { userId: doctor.id, template: 'consultation.cancelled.doctor' } })).not.toBeNull();
    await http().post('/api/v1/doctors/consultations/' + appointmentId + '/accept').set(bearer(doctor.token)).expect(409);
  });

  it('anonymous and wrong-role denied on consultation routes', async () => {
    const { appointmentId } = await paidAppointment();
    await http().get('/api/v1/doctors/consultations/' + appointmentId + '/case').expect(401);
    const p = await registerPatient();
    await http().post('/api/v1/doctors/consultations/' + appointmentId + '/accept').set(bearer(p.token)).expect(403);
  });
});