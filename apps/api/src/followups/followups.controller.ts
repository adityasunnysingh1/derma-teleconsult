import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import { bookFollowUpSchema, followUpListQuerySchema } from '@derma/contracts';
import type { BookFollowUpInput, FollowUpListQuery } from '@derma/contracts';
import type { AuthedRequest, AuthUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { FollowUpsService } from './followups.service';

@Controller()
@UseGuards(RolesGuard)
export class FollowUpsController {
  constructor(private readonly svc: FollowUpsService) {}

  @Roles('PATIENT')
  @Post('consultations/:id/follow-up')
  @HttpCode(201)
  book(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodValidationPipe(bookFollowUpSchema)) b: BookFollowUpInput, @Req() r: AuthedRequest) {
    return this.svc.book(u, id, b.startsAt, r.ip);
  }

  @Get('follow-ups/me')
  mine(@CurrentUser() u: AuthUser, @Query(new ZodValidationPipe(followUpListQuerySchema)) q: FollowUpListQuery) {
    return this.svc.mine(u, q);
  }

  // Cron-callable. Idempotent; a real scheduler should invoke this on a fixed interval.
  @Roles('ADMIN')
  @Post('reminders/dispatch')
  @HttpCode(200)
  dispatch(@CurrentUser() u: AuthUser, @Req() r: AuthedRequest) {
    return this.svc.dispatchReminders(u, r.ip);
  }
}