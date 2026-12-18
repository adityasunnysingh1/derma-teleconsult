import { Injectable } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export interface AuditEntry {
  actorId?: string;
  actorRole?: Role;
  action: string;
  resourceType: string;
  resourceId?: string;
  subjectUserId?: string;
  ip?: string;
  metadata?: Prisma.InputJsonValue;
}

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  // Accepts a transaction client so audit rows commit atomically with the action.
  log(entry: AuditEntry, client: Prisma.TransactionClient | PrismaService = this.prisma) {
    return client.auditLog.create({
      data: {
        actorId: entry.actorId,
        actorRole: entry.actorRole,
        action: entry.action,
        resourceType: entry.resourceType,
        resourceId: entry.resourceId,
        subjectUserId: entry.subjectUserId,
        ip: entry.ip,
        metadata: entry.metadata,
      },
    });
  }
}