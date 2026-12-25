import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, ReportKind, ReportStatus } from '@prisma/client';
import type { CreateReportInput, ReportCompleteInput, ReportFailInput, ReportListQuery } from '@derma/contracts';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';

const REPORT_TRANSITIONS: Record<ReportStatus, ReportStatus[]> = {
  PENDING: ['RUNNING'],
  RUNNING: ['COMPLETED', 'FAILED'],
  COMPLETED: [],
  FAILED: [],
};

@Injectable()
export class AdminReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private assertAdmin(actor: AuthUser): void {
    if (actor.role !== 'ADMIN') {
      throw new ForbiddenException({ code: 'FORBIDDEN_ROLE', message: 'Reports are admin only' });
    }
  }

  async create(actor: AuthUser, input: CreateReportInput, ip?: string) {
    this.assertAdmin(actor);

    if (input.fromDate.getTime() > input.toDate.getTime()) {
      throw new BadRequestException({ code: 'INVALID_DATE_RANGE', message: 'fromDate must be <= toDate' });
    }

    return this.prisma.$transaction(async (tx) => {
      const report = await tx.report.create({
        data: {
          kind: input.kind as ReportKind,
          status: 'PENDING',
          requestedById: actor.id,
          fromDate: input.fromDate,
          toDate: input.toDate,
          params: (input.params ?? {}) as Prisma.InputJsonValue,
        },
      });

      await this.audit.log(
        {
          actorId: actor.id,
          actorRole: 'ADMIN',
          action: 'admin.report_create',
          resourceType: 'report',
          resourceId: report.id,
          ip,
          metadata: {
            kind: report.kind,
            fromDate: report.fromDate.toISOString(),
            toDate: report.toDate.toISOString(),
          },
        },
        tx,
      );

      return report;
    });
  }

  async list(actor: AuthUser, query: ReportListQuery, ip?: string) {
    this.assertAdmin(actor);

    const where: Prisma.ReportWhereInput = {};

    if (query.kind) {
      where.kind = query.kind as ReportKind;
    }

    if (query.status) {
      where.status = query.status as ReportStatus;
    }

    const skip = (query.page - 1) * query.pageSize;

    const [items, total] = await this.prisma.$transaction([
      this.prisma.report.findMany({
        where,
        skip,
        take: query.pageSize,
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.report.count({ where }),
    ]);

    await this.audit.log({
      actorId: actor.id,
      actorRole: 'ADMIN',
      action: 'admin.report_list_read',
      resourceType: 'report',
      ip,
      metadata: {
        kind: query.kind ?? null,
        status: query.status ?? null,
        page: query.page,
        pageSize: query.pageSize,
      },
    });

    return { items, total, page: query.page, pageSize: query.pageSize };
  }

  async get(actor: AuthUser, id: string, ip?: string) {
    this.assertAdmin(actor);

    const report = await this.prisma.report.findUnique({ where: { id } });

    if (!report) {
      throw new NotFoundException({ code: 'REPORT_NOT_FOUND', message: 'Report not found' });
    }

    await this.audit.log({
      actorId: actor.id,
      actorRole: 'ADMIN',
      action: 'admin.report_read',
      resourceType: 'report',
      resourceId: id,
      ip,
    });

    return report;
  }

  async start(actor: AuthUser, id: string, ip?: string) {
    this.assertAdmin(actor);
    return this.transition(actor, id, 'RUNNING', ip, {});
  }

  async complete(actor: AuthUser, id: string, input: ReportCompleteInput, ip?: string) {
    this.assertAdmin(actor);

    const extra: Prisma.ReportUpdateInput = { completedAt: new Date() };

    if (input.rowCount !== undefined) {
      extra.rowCount = input.rowCount;
    }

    if (input.fileKey !== undefined) {
      extra.fileKey = input.fileKey;
    }

    return this.transition(actor, id, 'COMPLETED', ip, extra);
  }

  async fail(actor: AuthUser, id: string, input: ReportFailInput, ip?: string) {
    this.assertAdmin(actor);

    const extra: Prisma.ReportUpdateInput = { error: input.error };

    return this.transition(actor, id, 'FAILED', ip, extra);
  }

  private async transition(
    actor: AuthUser,
    id: string,
    to: ReportStatus,
    ip: string | undefined,
    extra: Prisma.ReportUpdateInput,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.report.findUnique({ where: { id } });

      if (!existing) {
        throw new NotFoundException({ code: 'REPORT_NOT_FOUND', message: 'Report not found' });
      }

      if (!REPORT_TRANSITIONS[existing.status].includes(to)) {
        throw new ConflictException({
          code: 'INVALID_REPORT_TRANSITION',
          message: `Cannot move from ${existing.status} to ${to}`,
          from: existing.status,
          to,
        });
      }

      const report = await tx.report.update({
        where: { id },
        data: { ...extra, status: to },
      });

      await this.audit.log(
        {
          actorId: actor.id,
          actorRole: 'ADMIN',
          action: `admin.report_${to.toLowerCase()}`,
          resourceType: 'report',
          resourceId: id,
          ip,
          metadata: {
            previousStatus: existing.status,
            to,
          },
        },
        tx,
      );

      return report;
    });
  }
}
