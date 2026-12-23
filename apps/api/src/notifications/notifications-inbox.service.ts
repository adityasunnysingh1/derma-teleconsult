import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { NotificationListQuery } from '@derma/contracts';
import type { AuthUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';

// FR-30/31: the persisted Notification row IS the in-app delivery, so the inbox works even
// before a push provider exists. Every query is scoped to the caller - never another user's.
@Injectable()
export class NotificationsInboxService {
  constructor(private readonly prisma: PrismaService) {}

  async list(actor: AuthUser, q: NotificationListQuery) {
    const where: Prisma.NotificationWhereInput = { userId: actor.id, ...(q.unreadOnly ? { readAt: null } : {}) };
    const [total, unread, rows] = await this.prisma.$transaction([
      this.prisma.notification.count({ where }),
      this.prisma.notification.count({ where: { userId: actor.id, readAt: null } }),
      this.prisma.notification.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    ]);
    return {
      items: rows.map((r) => ({
        id: r.id, channel: r.channel, template: r.template, payload: r.payload, status: r.status,
        readAt: r.readAt?.toISOString() ?? null, createdAt: r.createdAt.toISOString(),
      })),
      total, unread, page: q.page, pageSize: q.pageSize,
    };
  }

  async unreadCount(actor: AuthUser) {
    return { unread: await this.prisma.notification.count({ where: { userId: actor.id, readAt: null } }) };
  }

  /** Idempotent: re-reading returns the original timestamp instead of overwriting it. */
  async markRead(actor: AuthUser, id: string) {
    const row = await this.prisma.notification.findFirst({ where: { id, userId: actor.id }, select: { id: true, readAt: true } });
    if (!row) throw new NotFoundException({ code: 'NOTIFICATION_NOT_FOUND', message: 'Notification not found' });
    if (row.readAt) return { id: row.id, readAt: row.readAt.toISOString(), alreadyRead: true };
    const upd = await this.prisma.notification.updateMany({ where: { id, userId: actor.id, readAt: null }, data: { readAt: new Date() } });
    const after = await this.prisma.notification.findUnique({ where: { id }, select: { readAt: true } });
    return { id, readAt: (after?.readAt ?? new Date()).toISOString(), alreadyRead: upd.count === 0 };
  }

  async markAllRead(actor: AuthUser) {
    const res = await this.prisma.notification.updateMany({ where: { userId: actor.id, readAt: null }, data: { readAt: new Date() } });
    return { updated: res.count };
  }
}