import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildQuestionnaire } from '@derma/contracts';
import type { SkinConcernValue } from '@derma/contracts';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { ADMIN_PASSWORD, createAdmin, DEV_CODE, doctorPayload, newPhone, patientProfile } from './helpers';

const UPLOAD_DIR = path.resolve(process.cwd(), `.data/test-uploads-${randomUUID()}`);
const CANARY = 'DERMA-EXIF-CANARY';

async function makeJpeg(width = 800, height = 600, withExif = false): Promise<Buffer> {
  // Noise (not a flat colour) guarantees a real >1KB file at every size, so the
  // dimension guards are exercised instead of the FILE_TOO_SMALL floor.
  const raw = Buffer.alloc(width * height * 3);
  for (let i = 0; i < raw.length; i += 3) {
    raw[i] = (Math.random() * 255) | 0;
    raw[i + 1] = (Math.random() * 255) | 0;
    raw[i + 2] = (Math.random() * 255) | 0;
  }
  let img = sharp(raw, { raw: { width, height, channels: 3 } });
  if (withExif) img = img.withMetadata({ exif: { IFD0: { Copyright: CANARY } } });
  return img.jpeg().toBuffer();
}

function answersFor(concerns: SkinConcernValue[]) {
  const a: Record<string, unknown> = {};
  for (const q of buildQuestionnaire(concerns)) {
    if (!q.required) continue;
    if (q.type === 'int') a[q.key] = q.min ?? 0;
    else if (q.type === 'bool') a[q.key] = false;
    else if (q.type === 'enum') a[q.key] = q.options![0];
    else a[q.key] = 'none';
  }
  return a;
}

describe('Skin image pipeline FR-06 / NFR-13 / BR-02 (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());
  const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

  beforeAll(async () => {
    process.env.STORAGE_DRIVER = 'local';
    process.env.STORAGE_LOCAL_DIR = UPLOAD_DIR;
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
    await rm(UPLOAD_DIR, { recursive: true, force: true });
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

  async function newAssessment(token: string, submit = false) {
    const res = await http()
      .post('/api/v1/assessments')
      .set(bearer(token))
      .send({ concerns: ['ACNE'], answers: answersFor(['ACNE']) })
      .expect(201);
    if (submit) await http().post(`/api/v1/assessments/${res.body.id}/submit`).set(bearer(token)).expect(200);
    return res.body.id as string;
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

  const upload = (token: string, assessmentId: string, buf: Buffer, kind = 'FRONT', contentType = 'image/jpeg') =>
    http()
      .post(`/api/v1/assessments/${assessmentId}/images`)
      .set(bearer(token))
      .field('kind', kind)
      .attach('file', buf, { filename: 'skin.jpg', contentType });

  it('uploads a valid image, stores metadata and a thumbnail', async () => {
    const p = await registerPatient();
    const a = await newAssessment(p.token);
    const res = await upload(p.token, a, await makeJpeg()).expect(201);
    expect(res.body.kind).toBe('FRONT');
    expect(res.body.mimeType).toBe('image/jpeg');
    expect(res.body.width).toBe(800);
    expect(res.body.height).toBe(600);
    expect(res.body.thumbWidth).toBeLessThanOrEqual(320);
    expect(res.body.deduplicated).toBe(false);
    expect(res.body.contentUrl).toContain('/images/');
    expect(res.body.originalKey).toBeUndefined(); // storage keys never leak
  });

  it('strips EXIF/GPS metadata from the stored bytes', async () => {
    const p = await registerPatient();
    const a = await newAssessment(p.token);
    const source = await makeJpeg(800, 600, true);
    expect(source.includes(Buffer.from(CANARY))).toBe(true);
    const res = await upload(p.token, a, source).expect(201);
    const stored = await http().get(`/api/v1/images/${res.body.id}/content`).set(bearer(p.token)).expect(200);
    expect(Buffer.from(stored.body).includes(Buffer.from(CANARY))).toBe(false);
  });

  it('rejects non-image bytes even when the mimetype claims image/jpeg', async () => {
    const p = await registerPatient();
    const a = await newAssessment(p.token);
    const fake = Buffer.from('this is plain text pretending to be a jpeg. '.repeat(40));
    const res = await upload(p.token, a, fake).expect(415);
    expect(res.body.code).toBe('UNSUPPORTED_IMAGE_TYPE');
  });

  it('rejects SVG payloads', async () => {
    const p = await registerPatient();
    const a = await newAssessment(p.token);
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"></svg>'.repeat(20));
    await upload(p.token, a, svg, 'OTHER', 'image/svg+xml').expect(415);
  });

  it('enforces size limits (tiny payload and >10MB transport)', async () => {
    const p = await registerPatient();
    const a = await newAssessment(p.token);
    const tiny = await upload(p.token, a, Buffer.alloc(64)).expect(400);
    expect(tiny.body.code).toBe('FILE_TOO_SMALL');
    const huge = await upload(p.token, a, Buffer.alloc(12 * 1024 * 1024)).expect(413);
    expect(huge.body.code).toBe('FILE_TOO_LARGE');
  });

  it('enforces clinical dimension bounds', async () => {
    const p = await registerPatient();
    const a = await newAssessment(p.token);
    const small = await upload(p.token, a, await makeJpeg(150, 150)).expect(400);
    expect(small.body.code).toBe('IMAGE_TOO_SMALL');
    const big = await upload(p.token, a, await makeJpeg(8100, 300)).expect(400);
    expect(big.body.code).toBe('IMAGE_TOO_LARGE');
  });

  it('downscales very large photos to the clinical maximum edge', async () => {
    const p = await registerPatient();
    const a = await newAssessment(p.token);
    const res = await upload(p.token, a, await makeJpeg(3000, 2000)).expect(201);
    expect(res.body.width).toBe(2560);
  });

  it('is idempotent for identical retries (NFR-12)', async () => {
    const p = await registerPatient();
    const a = await newAssessment(p.token);
    const buf = await makeJpeg(900, 700);
    const first = await upload(p.token, a, buf).expect(201);
    const retry = await upload(p.token, a, buf).expect(200);
    expect(retry.body.id).toBe(first.body.id);
    expect(retry.body.deduplicated).toBe(true);
    const list = await http().get(`/api/v1/assessments/${a}/images`).set(bearer(p.token)).expect(200);
    expect(list.body.total).toBe(1);
  });

  it('BR-02/BR-07: only the owning patient can read image content', async () => {
    const owner = await registerPatient();
    const a = await newAssessment(owner.token);
    const img = await upload(owner.token, a, await makeJpeg()).expect(201);
    const url = `/api/v1/images/${img.body.id}/content`;

    const other = await registerPatient();
    const denied = await http().get(url).set(bearer(other.token)).expect(403);
    expect(denied.body.code).toBe('MEDICAL_ACCESS_DENIED');
    await http().get(url).set(bearer(await doctorToken())).expect(403);
    await http().get(url).set(bearer(await adminToken())).expect(403);
    await http().get(url).expect(401);

    const ok = await http().get(url).set(bearer(owner.token)).expect(200);
    expect(ok.headers['content-type']).toContain('image/jpeg');
    expect(ok.headers['cache-control']).toContain('no-store');
  });

  it('serves a thumbnail variant', async () => {
    const p = await registerPatient();
    const a = await newAssessment(p.token);
    const img = await upload(p.token, a, await makeJpeg(1200, 900)).expect(201);
    const thumb = await http()
      .get(`/api/v1/images/${img.body.id}/content?variant=thumbnail`)
      .set(bearer(p.token))
      .expect(200);
    const meta = await sharp(Buffer.from(thumb.body)).metadata();
    expect(meta.width).toBeLessThanOrEqual(320);
  });

  it('soft-deletes an image and blocks further access', async () => {
    const p = await registerPatient();
    const a = await newAssessment(p.token);
    const img = await upload(p.token, a, await makeJpeg()).expect(201);
    await http().delete(`/api/v1/images/${img.body.id}`).set(bearer(p.token)).expect(200);
    await http().get(`/api/v1/images/${img.body.id}/content`).set(bearer(p.token)).expect(404);
    const list = await http().get(`/api/v1/assessments/${a}/images`).set(bearer(p.token)).expect(200);
    expect(list.body.total).toBe(0);
  });

  it('audits uploads, access and deletion (NFR-08)', async () => {
    const p = await registerPatient();
    const a = await newAssessment(p.token);
    const img = await upload(p.token, a, await makeJpeg()).expect(201);
    await http().get(`/api/v1/images/${img.body.id}/content`).set(bearer(p.token)).expect(200);
    await http().delete(`/api/v1/images/${img.body.id}`).set(bearer(p.token)).expect(200);
    for (const action of ['image.uploaded', 'image.accessed', 'image.deleted']) {
      const row = await prisma.auditLog.findFirst({ where: { action, resourceId: img.body.id } });
      expect(row).not.toBeNull();
    }
  });

  it('allows additional images after submission and rejects a missing file', async () => {
    const p = await registerPatient();
    const a = await newAssessment(p.token, true);
    await upload(p.token, a, await makeJpeg(), 'CLOSE_UP').expect(201);
    const missing = await http()
      .post(`/api/v1/assessments/${a}/images`)
      .set(bearer(p.token))
      .field('kind', 'FRONT')
      .expect(400);
    expect(missing.body.code).toBe('FILE_REQUIRED');
  });
});