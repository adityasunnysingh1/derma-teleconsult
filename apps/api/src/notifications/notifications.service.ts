import { Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { NotificationChannel } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { NOTIFICATION_PROVIDER } from './notification-provider.interface';
import type { NotificationProvider } from './notification-provider.interface';

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(NOTIFICATION_PROVIDER) private readonly provider: NotificationProvider,
  ) {}

  /**
   * Persist first (PENDING), then dispatch, then mark SENT/FAILED. The row is the audit-grade
   * record (NFR-08); a provider failure never throws to the caller so a notification outage
   * can't roll back a committed booking/payment (NFR-06 reliability over perfection).
   */
  async dispatch(userId: string, channel: NotificationChannel, template: string, payload: Record<string, unknown>) {
    const row = await this.prisma.notification.create({ data: { userId, channel, template, payload: payload as Prisma.InputJsonValue } });
    try {
      const res = await this.provider.send({ userId, channel, template, payload });
      return await this.prisma.notification.update({
        where: { id: row.id },
        data: { status: 'SENT', providerMessageId: res.providerMessageId },
      });
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e);
      this.logger.warn(`notification ${template} -> ${userId} failed: ${error}`);
      return await this.prisma.notification.update({ where: { id: row.id }, data: { status: 'FAILED', error } });
    }
  }
}