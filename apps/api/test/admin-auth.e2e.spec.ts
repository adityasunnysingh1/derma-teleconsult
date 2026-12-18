import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { totpGenerate } from '../src/auth/totp';
import { PrismaService } from '../src/prisma/prisma.service';
import { ADMIN_PASSWORD, createAdmin, DEV_CODE, newPhone, patientProfile } from './helpers';

describe('Admin auth FR-38 (e2e)', () => {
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

  const login = (email: string, password: string, totpCode?: string) =>
    http().post('/api/v1/admin/auth/login').send({ email, password, totpCode });

  it('rejects unknown email and wrong password with the same code', async () => {
    const admin = await createAdmin(prisma);
    const unknown = await login('nobody@test.derma', ADMIN_PASSWORD).expect(401);
    expect(unknown.body.code).toBe('INVALID_CREDENTIALS');
    const wrong = await login(admin.email!, 'Wrong-Password-9').expect(401);
    expect(wrong.body.code).toBe('INVALID_CREDENTIALS');
  });

  it('logs in without MFA when not enrolled, and can list doctors', async () => {
    const admin = await createAdmin(prisma);
    const res = await login(admin.email!, ADMIN_PASSWORD).expect(200);
    expect(res.body.user.role).toBe('ADMIN');
    const list = await http()
      .get('/api/v1/admin/doctors')
      .set('Authorization', `Bearer ${res.body.accessToken}`)
      .expect(200);
    expect(Array.isArray(list.body.items)).toBe(true);
    const audit = await prisma.auditLog.findFirst({ where: { action: 'admin.login', actorId: admin.id } });
    expect(audit).not.toBeNull();
  });

  it('denies patients and anonymous callers on admin routes', async () => {
    await http().get('/api/v1/admin/doctors').expect(401);
    const phone = newPhone();
    await http().post('/api/v1/auth/otp/request').send({ phone }).expect(200);
    const v = await http().post('/api/v1/auth/otp/verify').send({ phone, code: DEV_CODE }).expect(200);
    const reg = await http()
      .post('/api/v1/auth/register')
      .send({ registrationToken: v.body.registrationToken, ...patientProfile })
      .expect(201);
    const res = await http()
      .get('/api/v1/admin/doctors')
      .set('Authorization', `Bearer ${reg.body.accessToken}`)
      .expect(403);
    expect(res.body.code).toBe('FORBIDDEN_ROLE');
  });

  it('enrolls TOTP and then requires a valid code at login', async () => {
    const admin = await createAdmin(prisma);
    const first = await login(admin.email!, ADMIN_PASSWORD).expect(200);
    const authHeader = { Authorization: `Bearer ${first.body.accessToken}` };

    const setup = await http().post('/api/v1/admin/auth/totp/setup').set(authHeader).expect(200);
    expect(setup.body.secret).toBeTruthy();
    expect(setup.body.otpauthUri).toContain('otpauth://totp/');

    const goodCode = totpGenerate(setup.body.secret);
    const badCode = goodCode === '000000' ? '111111' : '000000';
    await http().post('/api/v1/admin/auth/totp/confirm').set(authHeader).send({ code: badCode }).expect(401);
    await http().post('/api/v1/admin/auth/totp/confirm').set(authHeader).send({ code: goodCode }).expect(200);

    const noCode = await login(admin.email!, ADMIN_PASSWORD).expect(401);
    expect(noCode.body.code).toBe('MFA_REQUIRED');
    const wrongCode = await login(admin.email!, ADMIN_PASSWORD, badCode).expect(401);
    expect(wrongCode.body.code).toBe('MFA_INVALID');
    await login(admin.email!, ADMIN_PASSWORD, totpGenerate(setup.body.secret)).expect(200);

    await http().post('/api/v1/admin/auth/totp/setup').set(authHeader).expect(409);
  });

  it('blocks OTP login for admins (no password/MFA bypass)', async () => {
    const admin = await createAdmin(prisma);
    await http().post('/api/v1/auth/otp/request').send({ phone: admin.phone }).expect(200);
    const res = await http()
      .post('/api/v1/auth/otp/verify')
      .send({ phone: admin.phone, code: DEV_CODE })
      .expect(403);
    expect(res.body.code).toBe('ADMIN_PASSWORD_LOGIN_REQUIRED');
  });
});