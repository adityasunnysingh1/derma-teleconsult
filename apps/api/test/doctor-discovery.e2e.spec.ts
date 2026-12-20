import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { randomBytes } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { ADMIN_PASSWORD, createAdmin, DEV_CODE, doctorPayload, newPhone, patientProfile } from './helpers';

// Shared-DB discipline: every doctor gets a UNIQUE token in name+specialization, and every
// presence/absence assertion filters by that token. We never scan an unfiltered page-1 list,
// because other e2e files populate the same database concurrently.
describe('Doctor discovery FR-08/09/10 + BR-07 (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());
  const bearer = (t: string) => ({ Authorization: 'Bearer ' + t });
  const tok = () => 'DSC' + randomBytes(6).toString('hex');

  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ThrottlerGuard).useValue({ canActivate: () => true }).compile();
    app = mod.createNestApplication();
    app.setGlobalPrefix('api/v1', { exclude: ['health'] });
    await app.init();
    prisma = app.get(PrismaService);
  });
  afterAll(async () => { if (app) await app.close(); });

  async function adminHdr() {
    const a = await createAdmin(prisma);
    const l = await http().post('/api/v1/admin/auth/login').send({ email: a.email, password: ADMIN_PASSWORD }).expect(200);
    return bearer(l.body.accessToken);
  }

  async function discoDoctor(opts: { approve?: boolean; modes?: Array<'CHAT' | 'VIDEO'>; fee?: number; exp?: number; langs?: string[] } = {}) {
    const token = tok();
    const phone = newPhone();
    await http().post('/api/v1/auth/otp/request').send({ phone }).expect(200);
    const v = await http().post('/api/v1/auth/otp/verify').send({ phone, code: DEV_CODE }).expect(200);
    const reg = await http().post('/api/v1/doctors/register').send({
      registrationToken: v.body.registrationToken,
      ...doctorPayload(),
      name: token + ' Clinic',
      specialization: token,
      experienceYears: opts.exp ?? 10,
      languages: opts.langs ?? ['English', 'Hindi'],
    }).expect(201);
    const id = reg.body.user.id as string;
    const docToken = reg.body.accessToken as string;
    if (opts.approve) {
      const h = await adminHdr();
      await http().post('/api/v1/admin/doctors/' + id + '/review').set(h).expect(200);
      await http().post('/api/v1/admin/doctors/' + id + '/approve').set(h).expect(200);
      if (opts.modes && opts.modes.length) {
        await http().put('/api/v1/doctors/me/fees').set(bearer(docToken))
          .send({ fees: opts.modes.map((m) => ({ mode: m, amountPaise: opts.fee ?? 99900 })) }).expect(200);
      }
    }
    return { id, token, docToken };
  }

  it('FR-08: free-text q matches name/specialization; approved doctor is returned, pending is not', async () => {
    const ok = await discoDoctor({ approve: true, modes: ['CHAT'] });
    const found = await http().get('/api/v1/doctors/search?q=' + ok.token).expect(200);
    expect(found.body.items.some((x: { id: string }) => x.id === ok.id)).toBe(true);
    expect(found.body.total).toBeGreaterThanOrEqual(1);

    const pending = await discoDoctor({ approve: false });
    const none = await http().get('/api/v1/doctors/search?q=' + pending.token).expect(200);
    expect(none.body.items).toHaveLength(0);
  });

  it('FR-09: mode + maxFee filters are applied in the DB, not post-pagination', async () => {
    const d = await discoDoctor({ approve: true, modes: ['CHAT'], fee: 99900 });
    const video = await http().get('/api/v1/doctors/search?q=' + d.token + '&mode=VIDEO').expect(200);
    expect(video.body.items).toHaveLength(0);
    const chat = await http().get('/api/v1/doctors/search?q=' + d.token + '&mode=CHAT').expect(200);
    expect(chat.body.items.some((x: { id: string }) => x.id === d.id)).toBe(true);
    const cheap = await http().get('/api/v1/doctors/search?q=' + d.token + '&mode=CHAT&maxFeePaise=50000').expect(200);
    expect(cheap.body.items).toHaveLength(0);
    const pricey = await http().get('/api/v1/doctors/search?q=' + d.token + '&mode=CHAT&maxFeePaise=100000').expect(200);
    expect(pricey.body.items.some((x: { id: string }) => x.id === d.id)).toBe(true);
  });

  it('FR-09: specialization / language / experienceMin filters', async () => {
    const d = await discoDoctor({ approve: true, modes: ['CHAT'], exp: 7, langs: ['English', 'Tamil'] });
    const spec = await http().get('/api/v1/doctors/search?specialization=' + d.token).expect(200);
    expect(spec.body.items.some((x: { id: string }) => x.id === d.id)).toBe(true);
    const langHit = await http().get('/api/v1/doctors/search?q=' + d.token + '&language=Tamil').expect(200);
    expect(langHit.body.items.some((x: { id: string }) => x.id === d.id)).toBe(true);
    const langMiss = await http().get('/api/v1/doctors/search?q=' + d.token + '&language=French').expect(200);
    expect(langMiss.body.items).toHaveLength(0);
    const expHit = await http().get('/api/v1/doctors/search?q=' + d.token + '&experienceMin=5').expect(200);
    expect(expHit.body.items.some((x: { id: string }) => x.id === d.id)).toBe(true);
    const expMiss = await http().get('/api/v1/doctors/search?q=' + d.token + '&experienceMin=20').expect(200);
    expect(expMiss.body.items).toHaveLength(0);
  });

  it('FR-09: gender filter (set via FR-10 edit) + isAccepting partition', async () => {
    const d = await discoDoctor({ approve: true, modes: ['CHAT'] });
    await http().patch('/api/v1/doctors/me/profile').set(bearer(d.docToken)).send({ gender: 'MALE' }).expect(200);
    const male = await http().get('/api/v1/doctors/search?q=' + d.token + '&gender=MALE').expect(200);
    expect(male.body.items.some((x: { id: string }) => x.id === d.id)).toBe(true);
    const female = await http().get('/api/v1/doctors/search?q=' + d.token + '&gender=FEMALE').expect(200);
    expect(female.body.items).toHaveLength(0);
    // isAccepting is non-nullable (@default(false)); approve semantics are not assumed here.
    // Prove the filter is DB-side: the doctor lands in exactly one of the true/false partitions,
    // and in at least one (which also proves it is not excluded by the base APPROVED+ACTIVE gate).
    const accTrue = await http().get('/api/v1/doctors/search?q=' + d.token + '&isAccepting=true').expect(200);
    const accFalse = await http().get('/api/v1/doctors/search?q=' + d.token + '&isAccepting=false').expect(200);
    const inTrue = accTrue.body.items.some((x: { id: string }) => x.id === d.id);
    const inFalse = accFalse.body.items.some((x: { id: string }) => x.id === d.id);
    expect(inTrue !== inFalse).toBe(true);
    expect(inTrue || inFalse).toBe(true);
  });

  it('FR-08: sort by experience is deterministic on a token-scoped pair; pagination returns a real total', async () => {
    const prefix = 'SRT' + randomBytes(6).toString('hex');
    const mk = async (exp: number, suffix: string) => {
      const phone = newPhone();
      await http().post('/api/v1/auth/otp/request').send({ phone }).expect(200);
      const v = await http().post('/api/v1/auth/otp/verify').send({ phone, code: DEV_CODE }).expect(200);
      const reg = await http().post('/api/v1/doctors/register').send({ registrationToken: v.body.registrationToken, ...doctorPayload(), name: prefix + ' ' + suffix, specialization: prefix, experienceYears: exp }).expect(201);
      const id = reg.body.user.id as string;
      const h = await adminHdr();
      await http().post('/api/v1/admin/doctors/' + id + '/review').set(h).expect(200);
      await http().post('/api/v1/admin/doctors/' + id + '/approve').set(h).expect(200);
    };
    await mk(5, 'A'); await mk(15, 'B');
    const sorted = await http().get('/api/v1/doctors/search?q=' + prefix + '&sort=experience').expect(200);
    expect(sorted.body.items[0].experienceYears).toBe(15);
    const paged = await http().get('/api/v1/doctors/search?q=' + prefix + '&pageSize=1&page=1').expect(200);
    expect(paged.body.items).toHaveLength(1);
    expect(paged.body.total).toBeGreaterThanOrEqual(2);
    expect(paged.body.pageSize).toBe(1);
    expect(paged.body.totalPages).toBeGreaterThanOrEqual(2);
  });

  it('BR-07: discovery DTO leaks no private/onboarding fields', async () => {
    const d = await discoDoctor({ approve: true, modes: ['CHAT'] });
    const r = await http().get('/api/v1/doctors/search?q=' + d.token).expect(200);
    const item = r.body.items.find((x: { id: string }) => x.id === d.id);
    expect(item).toBeDefined();
    for (const bad of ['registrationNumber', 'registrationCouncil', 'verificationNote', 'verifiedById', 'documents', 'verificationStatus']) {
      expect(Object.keys(item)).not.toContain(bad);
    }
    expect(item).toHaveProperty('fees');
  });

  it('FR-10: doctor edits own bio/languages/gender (audited); patient + anonymous denied', async () => {
    const d = await discoDoctor({ approve: true, modes: ['CHAT'] });
    const res = await http().patch('/api/v1/doctors/me/profile').set(bearer(d.docToken))
      .send({ bio: '15 years in clinical dermatology.', languages: ['English', 'Kannada'], gender: 'FEMALE' }).expect(200);
    expect(res.body.bio).toBe('15 years in clinical dermatology.');
    expect(res.body.languages).toContain('Kannada');
    expect(res.body.gender).toBe('FEMALE');
    expect(await prisma.auditLog.findFirst({ where: { action: 'doctor.profile_updated', resourceId: d.id } })).not.toBeNull();
    await http().patch('/api/v1/doctors/me/profile').set(bearer(d.docToken)).send({}).expect(400);
    const pPhone = newPhone();
    await http().post('/api/v1/auth/otp/request').send({ phone: pPhone }).expect(200);
    const pv = await http().post('/api/v1/auth/otp/verify').send({ phone: pPhone, code: DEV_CODE }).expect(200);
    const pReg = await http().post('/api/v1/auth/register').send({ registrationToken: pv.body.registrationToken, ...patientProfile }).expect(201);
    await http().patch('/api/v1/doctors/me/profile').set(bearer(pReg.body.accessToken)).send({ bio: 'x' }).expect(403);
    await http().patch('/api/v1/doctors/me/profile').send({ bio: 'x' }).expect(401);
  });

  it('validation: bad sort / bad pageSize rejected on search', async () => {
    await http().get('/api/v1/doctors/search?sort=bogus').expect(400);
    await http().get('/api/v1/doctors/search?pageSize=999').expect(400);
  });
});