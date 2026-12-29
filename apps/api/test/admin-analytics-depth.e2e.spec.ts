import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { randomBytes } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { ADMIN_PASSWORD, createAdmin, DEV_CODE, doctorPayload, newPhone, patientProfile } from './helpers';

// P13: admin analytics depth (trend + leaderboard). Aggregates ONLY (BR-07), admin-only, audited.
// Trend assertions use per-bucket deltas on FIXED PAST dates (parallel files only stamp createdAt/
// capturedAt = now, so a past bucket is ours alone). Leaderboard assertions seed counts (8/8/5) that
// exceed any other spec's per-doctor completed count (<=~3), so our doctors occupy the global top
// slots despite the shared parallel DB's many approved rows; we assert set membership + intra-group
// order, never absolute indices, so a coincidental tie elsewhere cannot break them.
const ymdUTC = (d: Date) => d.toISOString().slice(0, 10);
const weekKeyUTC = (d: Date) => { const s = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())); s.setUTCDate(s.getUTCDate() - ((s.getUTCDay() + 6) % 7)); return 'week:' + s.toISOString().slice(0, 10); };
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000);

describe('Admin analytics depth FR-36/37 (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let adminId: string;
  let adminHdr: Record<string, string>;
  const http = () => request(app.getHttpServer());
  const bearer = (t: string) => ({ Authorization: 'Bearer ' + t });
  const TREND = '/api/v1/admin/analytics/trend';
  const BOARD = '/api/v1/admin/analytics/top-doctors';

  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ThrottlerGuard).useValue({ canActivate: () => true }).compile();
    app = mod.createNestApplication({ rawBody: true });
    app.setGlobalPrefix('api/v1', { exclude: ['health'] });
    await app.init();
    prisma = app.get(PrismaService);
    const a = await createAdmin(prisma);
    adminId = a.id;
    const l = await http().post('/api/v1/admin/auth/login').send({ email: a.email, password: ADMIN_PASSWORD }).expect(200);
    adminHdr = bearer(l.body.accessToken as string);
  });
  afterAll(async () => { if (app) await app.close(); });

  async function patient() {
    const phone = newPhone();
    await http().post('/api/v1/auth/otp/request').send({ phone }).expect(200);
    const v = await http().post('/api/v1/auth/otp/verify').send({ phone, code: DEV_CODE }).expect(200);
    const r = await http().post('/api/v1/auth/register').send({ registrationToken: v.body.registrationToken, ...patientProfile }).expect(201);
    return { id: r.body.user.id as string, token: r.body.accessToken as string };
  }
  async function pendingDoctor() {
    const phone = newPhone();
    await http().post('/api/v1/auth/otp/request').send({ phone }).expect(200);
    const v = await http().post('/api/v1/auth/otp/verify').send({ phone, code: DEV_CODE }).expect(200);
    const r = await http().post('/api/v1/doctors/register').send({ registrationToken: v.body.registrationToken, ...doctorPayload() }).expect(201);
    return { id: r.body.user.id as string, token: r.body.accessToken as string };
  }
  async function approve(docId: string) {
    await http().post('/api/v1/admin/doctors/' + docId + '/review').set(adminHdr).expect(200);
    await http().post('/api/v1/admin/doctors/' + docId + '/approve').set(adminHdr).expect(200);
  }
  const setStatus = (userId: string, s: string) => prisma.doctorProfile.update({ where: { userId }, data: { verificationStatus: s as never } });
  const seedAppt = (docId: string, patId: string, when: Date) =>
    prisma.appointment.create({ data: { doctorId: docId, patientId: patId, consultationType: 'CHAT', startsAt: when, endsAt: new Date(when.getTime() + 1_800_000), status: 'COMPLETED', createdAt: when } });
  const seedConsult = (apptId: string, docId: string, patId: string, completedAt: Date | null) =>
    prisma.consultation.create({ data: { appointmentId: apptId, doctorId: docId, patientId: patId, type: 'CHAT', completedAt } });
  const seedPay = (apptId: string, patId: string, amount: number, refunded: number, status: string, capturedAt: Date) =>
    prisma.payment.create({ data: { appointmentId: apptId, patientId: patId, amountPaise: amount, refundedPaise: refunded, status: status as never, provider: 'test', providerOrderId: 'po_' + randomBytes(8).toString('hex'), capturedAt } });

  const bucketVal = (points: Array<Record<string, unknown>>, key: string, field: string): number => {
    const p = points.find((x) => x.bucket === key);
    return p ? Number(p[field]) : 0;
  };

  it('trend: structure + per-bucket day/week deltas on a fixed past date', async () => {
    const p = await patient(); const d = await pendingDoctor(); await approve(d.id);
    const D = daysAgo(20); const key = ymdUTC(D); const wk = weekKeyUTC(D);
    const before = await http().get(TREND + '?days=30&bucket=day').set(adminHdr).expect(200);
    const bDay = bucketVal(before.body.points, key, 'appointmentsCreated');
    const bwBefore = await http().get(TREND + '?days=30&bucket=week').set(adminHdr).expect(200);
    const bWeek = bucketVal(bwBefore.body.points, wk, 'appointmentsCreated');
    for (let i = 0; i < 3; i++) await seedAppt(d.id, p.id, D);
    const after = await http().get(TREND + '?days=30&bucket=day').set(adminHdr).expect(200);
    const aw = await http().get(TREND + '?days=30&bucket=week').set(adminHdr).expect(200);
    expect(bucketVal(after.body.points, key, 'appointmentsCreated')).toBe(bDay + 3);
    expect(bucketVal(aw.body.points, wk, 'appointmentsCreated')).toBe(bWeek + 3);
    expect(after.body.window.bucket).toBe('day');
    const keys = after.body.points.map((x: { bucket: string }) => x.bucket);
    expect(keys).toEqual([...keys].sort());
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys.every((k: string) => /^\d{4}-\d{2}-\d{2}$/.test(k))).toBe(true);
    const leaves = JSON.stringify(after.body).match(/:\s*("[^"]*"|[\d.]+|null)/g) ?? [];
    expect(leaves.every((s) => /^:\s*(null|[\d.]+|"[^"]*")$/.test(s))).toBe(true);
    expect(aw.body.points.every((x: { bucket: string }) => /^week:\d{4}-\d{2}-\d{2}$/.test(x.bucket))).toBe(true);
  });

  it('trend: revenue nets amountPaise minus refundedPaise (exact bucket delta)', async () => {
    const p = await patient(); const d = await pendingDoctor(); await approve(d.id);
    const D = daysAgo(15); const key = ymdUTC(D);
    const before = await http().get(TREND + '?days=30&bucket=day').set(adminHdr).expect(200);
    const b0 = bucketVal(before.body.points, key, 'revenueNetPaise');
    const appt = await seedAppt(d.id, p.id, D);
    await seedPay(appt.id, p.id, 10000, 0, 'SUCCESSFUL', D);
    await seedPay(appt.id, p.id, 5000, 2000, 'PARTIALLY_REFUNDED', D);
    const after = await http().get(TREND + '?days=30&bucket=day').set(adminHdr).expect(200);
    expect(bucketVal(after.body.points, key, 'revenueNetPaise')).toBe(b0 + (10000 - 0) + (5000 - 2000));
  });

  it('trend: consultationsCompleted counts only rows with a non-null completedAt', async () => {
    const p = await patient(); const d = await pendingDoctor(); await approve(d.id);
    const D = daysAgo(10); const key = ymdUTC(D);
    const before = await http().get(TREND + '?days=30&bucket=day').set(adminHdr).expect(200);
    const b0 = bucketVal(before.body.points, key, 'consultationsCompleted');
    const a1 = await seedAppt(d.id, p.id, D); await seedConsult(a1.id, d.id, p.id, D);
    const a2 = await seedAppt(d.id, p.id, D); await seedConsult(a2.id, d.id, p.id, null);
    const after = await http().get(TREND + '?days=30&bucket=day').set(adminHdr).expect(200);
    expect(bucketVal(after.body.points, key, 'consultationsCompleted')).toBe(b0 + 1);
  });

  it('leaderboard sortBy=consultations: per-doctor counts, desc order, deterministic doctorId tiebreak', async () => {
    const p = await patient();
    const aldo = await pendingDoctor(); await approve(aldo.id);
    const bruno = await pendingDoctor(); await approve(bruno.id);
    const carla = await pendingDoctor(); await approve(carla.id);
    const D = daysAgo(12);
    for (let i = 0; i < 8; i++) { const a = await seedAppt(aldo.id, p.id, D); await seedConsult(a.id, aldo.id, p.id, D); }
    for (let i = 0; i < 8; i++) { const a = await seedAppt(bruno.id, p.id, D); await seedConsult(a.id, bruno.id, p.id, D); }
    for (let i = 0; i < 5; i++) { const a = await seedAppt(carla.id, p.id, D); await seedConsult(a.id, carla.id, p.id, D); }
    { const a = await seedAppt(carla.id, p.id, D); await seedConsult(a.id, carla.id, p.id, null); } // uncompleted excluded
    const res = await http().get(BOARD + '?sortBy=consultations&days=30&limit=50').set(adminHdr).expect(200);
    const vals = res.body.items.map((x: { value: number }) => x.value);
    expect(vals).toEqual([...vals].sort((a: number, b: number) => b - a));                 // descending
    const eights = res.body.items.filter((x: { value: number }) => x.value === 8).map((x: { doctorId: string }) => x.doctorId);
    expect(eights).toContain(aldo.id); expect(eights).toContain(bruno.id);                  // both present (8 > other specs' <=3)
    expect(eights).toEqual([...eights].sort((a, b) => a.localeCompare(b)));                 // value-8 group is doctorId-ascending
    const car = res.body.items.find((x: { doctorId: string }) => x.doctorId === carla.id);
    expect(car?.value).toBe(5);                                                            // 5 completed; the uncompleted row not counted
  });

  it('leaderboard sortBy=rating: reads denormalized ratingAvg, excludes unrated, orders desc', async () => {
        // BR-07 safety: keep the seed above any realistic rating (<= 5) for deterministic
        // ordering, but use a decimal so no 10+ consecutive-digit run can ever appear in the
        // payload and trip the BR-07 phone-number heuristic (/\+?\d{10,}/). A 13-digit integer
        // seed (1e12 + Date.now()) previously did exactly that and flaked this spec.
        const ratingBase = 1_000_000.9;
    const x = await pendingDoctor(); await approve(x.id); await prisma.doctorProfile.update({ where: { userId: x.id }, data: { ratingAvg: ratingBase, ratingCount: 300 } });
    const y = await pendingDoctor(); await approve(y.id); await prisma.doctorProfile.update({ where: { userId: y.id }, data: { ratingAvg: ratingBase + 1, ratingCount: 1 } });
    const z = await pendingDoctor(); await approve(z.id);
    const res = await http().get(BOARD + '?sortBy=rating&days=30&limit=50').set(adminHdr).expect(200);
    const ids = res.body.items.map((i: { doctorId: string }) => i.doctorId);
    expect(ids).toContain(x.id); expect(ids).toContain(y.id);
    expect(ids).not.toContain(z.id);
    const ix = ids.indexOf(x.id); const iy = ids.indexOf(y.id);
    expect(iy).toBeLessThan(ix);
    const xi = res.body.items.find((i: { doctorId: string }) => i.doctorId === x.id);
    expect(xi.ratingAvg).toBe(ratingBase); expect(xi.ratingCount).toBe(300);
  });

  it('leaderboard: only APPROVED doctors appear (PENDING/UNDER_REVIEW/REJECTED excluded)', async () => {
    const p = await patient(); const D = daysAgo(8);
    const ok = await pendingDoctor(); await approve(ok.id);
    const pend = await pendingDoctor();
    const ur = await pendingDoctor(); await setStatus(ur.id, 'UNDER_REVIEW');
    const rej = await pendingDoctor(); await setStatus(rej.id, 'REJECTED');
    for (let i = 0; i < 8; i++) { const a = await seedAppt(ok.id, p.id, D); await seedConsult(a.id, ok.id, p.id, D); } // high count -> survives global top-50 slice
    for (const id of [pend.id, ur.id, rej.id]) { const a = await seedAppt(id, p.id, D); await seedConsult(a.id, id, p.id, D); }
    const res = await http().get(BOARD + '?sortBy=consultations&days=30&limit=50').set(adminHdr).expect(200); // limit<=50 (contract max)
    const ids = res.body.items.map((i: { doctorId: string }) => i.doctorId);
    expect(ids).toContain(ok.id);
    expect(ids).not.toContain(pend.id); expect(ids).not.toContain(ur.id); expect(ids).not.toContain(rej.id); // excluded by APPROVED WHERE filter
  });

  it('BR-07: deep key scan finds no patient-identity or clinical field in either payload', async () => {
    const forbidden = ['phone','email','patientId','patientName','diagnosis','assessmentText','treatmentRecommendation','advice','inPersonReason','severity','recommendInPerson','comment','prescriptionId','medicines','notes','description','dob','gender'];
    const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const walk = (node: unknown, keys: Set<string>, strs: string[]) => {
      if (Array.isArray(node)) { for (const n of node) walk(n, keys, strs); return; }
      if (node && typeof node === 'object') { for (const [k, v] of Object.entries(node as Record<string, unknown>)) { keys.add(k); walk(v, keys, strs); } return; }
      if (typeof node === 'string') strs.push(node);
    };
    for (const url of [TREND + '?days=30&bucket=day', BOARD + '?sortBy=consultations&days=30']) {
      const r = await http().get(url).set(adminHdr).expect(200);
      const keys = new Set<string>(); const strs: string[] = [];
      walk(r.body, keys, strs);
      expect(keys.size).toBeGreaterThan(0);
      expect([...keys].filter((k) => forbidden.includes(k))).toEqual([]);
      expect(strs.every((s) => s.length <= 120)).toBe(true);
      expect(strs.every((s) => UUID_RE.test(s) || (!/\+?\d{10,}/.test(s) && !/@/.test(s)))).toBe(true);
    }
  });

  it('authorization + validation + audit: admin-only, both reads audited, bad params 400', async () => {
    await http().get(TREND).expect(401); await http().get(BOARD).expect(401);
    const p = await patient(); await http().get(TREND).set(bearer(p.token)).expect(403);
    const d = await pendingDoctor(); await http().get(BOARD).set(bearer(d.token)).expect(403);
    await http().get(TREND + '?bucket=month').set(adminHdr).expect(400);
    await http().get(BOARD + '?sortBy=gross').set(adminHdr).expect(400);
    await http().get(BOARD + '?limit=0').set(adminHdr).expect(400);
    await http().get(BOARD + '?limit=999').set(adminHdr).expect(400);
    await http().get(TREND + '?days=0').set(adminHdr).expect(400);
    await http().get(TREND + '?days=400').set(adminHdr).expect(400);
    await http().get(TREND + '?days=30').set(adminHdr).expect(200);
    await http().get(BOARD + '?days=30').set(adminHdr).expect(200);
    expect(await prisma.auditLog.findFirst({ where: { action: 'admin.analytics_trend_read', actorId: adminId } })).not.toBeNull();
    expect(await prisma.auditLog.findFirst({ where: { action: 'admin.analytics_leaderboard_read', actorId: adminId } })).not.toBeNull();
  });
});