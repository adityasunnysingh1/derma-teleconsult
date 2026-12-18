import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';

describe('audit_logs append-only (NFR-08)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    if (app) await app.close();
  });

  it('allows INSERT but blocks UPDATE and DELETE at the DB level', async () => {
    const row = await prisma.auditLog.create({
      data: { action: 'test.insert', resourceType: 'test' },
    });
    // Test rows intentionally remain: the table is append-only by design.
    await expect(
      prisma.$executeRawUnsafe(`UPDATE audit_logs SET action = 'tampered' WHERE id = '${row.id}'`),
    ).rejects.toThrow(/append-only/);
    await expect(
      prisma.$executeRawUnsafe(`DELETE FROM audit_logs WHERE id = '${row.id}'`),
    ).rejects.toThrow(/append-only/);
  });
});