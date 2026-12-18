import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { randomInt } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';

const DEV_CODE = '000000';
const newPhone = () => `+919${randomInt(100000000, 1000000000)}`;
const profile = { name: 'Test Patient', dob: '1996-05-10', gender: 'FEMALE', preferredLanguage: 'en' };

describe('Auth FR-01/FR-02 (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      // APP_GUARD providers must be overridden by DI token, not overrideGuard().
      // IP throttling is framework behavior; our per-phone limits are tested below.
      .overrideProvider(ThrottlerGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1', { exclude: ['health'] }); // mirror main.ts
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    if (app) await app.close();
  });

  async function registerFreshUser() {
    const phone = newPhone();
    await http().post('/api/v1/auth/otp/request').send({ phone }).expect(200);
    const verify = await http().post('/api/v1/auth/otp/verify').send({ phone, code: DEV_CODE }).expect(200);
    expect(verify.body.registrationRequired).toBe(true);
    const reg = await http()
      .post('/api/v1/auth/register')
      .send({ registrationToken: verify.body.registrationToken, ...profile })
      .expect(201);
    return { phone, ...reg.body };
  }

  it('registers a new patient end-to-end and /me works', async () => {
    const reg = await registerFreshUser();
    expect(reg.isNewUser).toBe(true);
    expect(reg.user.role).toBe('PATIENT');
    expect(reg.user.name).toBe(profile.name);
    const me = await http()
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${reg.accessToken}`)
      .expect(200);
    expect(me.body.id).toBe(reg.user.id);
  });

  it('rejects invalid phone numbers', async () => {
    const res = await http().post('/api/v1/auth/otp/request').send({ phone: '12345' }).expect(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
  });

  it('enforces resend cooldown', async () => {
    const phone = newPhone();
    await http().post('/api/v1/auth/otp/request').send({ phone }).expect(200);
    const res = await http().post('/api/v1/auth/otp/request').send({ phone }).expect(429);
    expect(res.body.code).toBe('OTP_COOLDOWN');
  });

  it('enforces the hourly OTP cap', async () => {
    const phone = newPhone();
    const old = new Date(Date.now() - 60_000);
    for (let i = 0; i < 5; i++) {
      await prisma.otpCode.create({
        data: { phone, purpose: 'LOGIN', codeHash: 'x', expiresAt: new Date(Date.now() + 300_000), createdAt: old },
      });
    }
    const res = await http().post('/api/v1/auth/otp/request').send({ phone }).expect(429);
    expect(res.body.code).toBe('OTP_RATE_LIMIT');
  });

  it('locks after 5 wrong attempts', async () => {
    const phone = newPhone();
    await http().post('/api/v1/auth/otp/request').send({ phone }).expect(200);
    for (let i = 0; i < 5; i++) {
      const res = await http().post('/api/v1/auth/otp/verify').send({ phone, code: '123456' }).expect(400);
      expect(res.body.code).toBe('OTP_INVALID');
    }
    const locked = await http().post('/api/v1/auth/otp/verify').send({ phone, code: DEV_CODE }).expect(400);
    expect(locked.body.code).toBe('OTP_LOCKED');
  });

  it('rejects an expired OTP', async () => {
    const phone = newPhone();
    await http().post('/api/v1/auth/otp/request').send({ phone }).expect(200);
    await prisma.otpCode.updateMany({ where: { phone }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const res = await http().post('/api/v1/auth/otp/verify').send({ phone, code: DEV_CODE }).expect(400);
    expect(res.body.code).toBe('OTP_EXPIRED');
  });

  it('logs in an existing user without re-registration and writes audit', async () => {
    const reg = await registerFreshUser();
    await prisma.otpCode.updateMany({
      where: { phone: reg.phone },
      data: { createdAt: new Date(Date.now() - 60_000) },
    });
    await http().post('/api/v1/auth/otp/request').send({ phone: reg.phone }).expect(200);
    const verify = await http().post('/api/v1/auth/otp/verify').send({ phone: reg.phone, code: DEV_CODE }).expect(200);
    expect(verify.body.isNewUser).toBe(false);
    expect(verify.body.user.id).toBe(reg.user.id);
    const audit = await prisma.auditLog.findFirst({ where: { action: 'auth.login', actorId: reg.user.id } });
    expect(audit).not.toBeNull();
  });

  it('rotates refresh tokens and revokes the whole family on reuse', async () => {
    const reg = await registerFreshUser();
    const r1 = await http().post('/api/v1/auth/refresh').send({ refreshToken: reg.refreshToken }).expect(200);
    expect(r1.body.refreshToken).not.toBe(reg.refreshToken);
    const reuse = await http().post('/api/v1/auth/refresh').send({ refreshToken: reg.refreshToken }).expect(401);
    expect(reuse.body.code).toBe('REFRESH_REUSED');
    // The stolen-family child must also be dead.
    await http().post('/api/v1/auth/refresh').send({ refreshToken: r1.body.refreshToken }).expect(401);
    const audit = await prisma.auditLog.findFirst({
      where: { action: 'auth.refresh_reuse_detected', actorId: reg.user.id },
    });
    expect(audit).not.toBeNull();
  });

  it('logout revokes the session family', async () => {
    const reg = await registerFreshUser();
    await http().post('/api/v1/auth/logout').send({ refreshToken: reg.refreshToken }).expect(200);
    await http().post('/api/v1/auth/refresh').send({ refreshToken: reg.refreshToken }).expect(401);
  });

  it('protects /me against missing and garbage tokens', async () => {
    await http().get('/api/v1/auth/me').expect(401);
    await http().get('/api/v1/auth/me').set('Authorization', 'Bearer garbage').expect(401);
  });

  it('rejects wrong token types in both directions', async () => {
    const phone = newPhone();
    await http().post('/api/v1/auth/otp/request').send({ phone }).expect(200);
    const verify = await http().post('/api/v1/auth/otp/verify').send({ phone, code: DEV_CODE }).expect(200);
    // registration token must not work as an access token
    await http()
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${verify.body.registrationToken}`)
      .expect(401);
    // access token must not work as a registration token
    const reg = await registerFreshUser();
    const res = await http()
      .post('/api/v1/auth/register')
      .send({ registrationToken: reg.accessToken, ...profile })
      .expect(401);
    expect(res.body.code).toBe('REGISTRATION_TOKEN_INVALID');
  });

  it('validates the registration profile (future dob, short name)', async () => {
    const phone = newPhone();
    await http().post('/api/v1/auth/otp/request').send({ phone }).expect(200);
    const verify = await http().post('/api/v1/auth/otp/verify').send({ phone, code: DEV_CODE }).expect(200);
    const token = verify.body.registrationToken;
    await http().post('/api/v1/auth/register').send({ registrationToken: token, ...profile, dob: '2999-01-01' }).expect(400);
    await http().post('/api/v1/auth/register').send({ registrationToken: token, ...profile, name: 'X' }).expect(400);
  });

  it('supersedes older OTPs when a new one is requested', async () => {
    const phone = newPhone();
    await http().post('/api/v1/auth/otp/request').send({ phone }).expect(200);
    const first = await prisma.otpCode.findFirst({ where: { phone }, orderBy: { createdAt: 'desc' } });
    await prisma.otpCode.updateMany({ where: { phone }, data: { createdAt: new Date(Date.now() - 60_000) } });
    await http().post('/api/v1/auth/otp/request').send({ phone }).expect(200);
    const reloaded = await prisma.otpCode.findUnique({ where: { id: first!.id } });
    expect(reloaded!.consumedAt).not.toBeNull();
  });
});