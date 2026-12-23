import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { notificationListQuerySchema } from '@derma/contracts';
import type { NotificationListQuery } from '@derma/contracts';
import type { AuthUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators';
import { RolesGuard } from '../auth/roles.guard';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { NotificationsInboxService } from './notifications-inbox.service';

@Controller('notifications')
@UseGuards(RolesGuard)
export class NotificationsInboxController {
  constructor(private readonly svc: NotificationsInboxService) {}

  @Get('me')
  list(@CurrentUser() u: AuthUser, @Query(new ZodValidationPipe(notificationListQuerySchema)) q: NotificationListQuery) {
    return this.svc.list(u, q);
  }

  @Get('me/unread-count')
  unread(@CurrentUser() u: AuthUser) { return this.svc.unreadCount(u); }

  @Patch(':id/read')
  @HttpCode(200)
  read(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.svc.markRead(u, id); }

  @Post('me/read-all')
  @HttpCode(200)
  readAll(@CurrentUser() u: AuthUser) { return this.svc.markAllRead(u); }
}