import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import { analyticsQuerySchema, analyticsTrendQuerySchema, topDoctorsQuerySchema } from '@derma/contracts';
import type { AnalyticsQuery, AnalyticsTrendQuery, TopDoctorsQuery } from '@derma/contracts';
import type { AuthedRequest, AuthUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { AdminAnalyticsService } from './admin-analytics.service';

@Controller('admin/analytics')
@UseGuards(RolesGuard)
@Roles('ADMIN')
export class AdminAnalyticsController {
  constructor(private readonly svc: AdminAnalyticsService) {}

  @Get('overview')
  overview(@CurrentUser() u: AuthUser, @Query(new ZodValidationPipe(analyticsQuerySchema)) q: AnalyticsQuery, @Req() r: AuthedRequest) {
    return this.svc.overview(u, q, r.ip);
  }

  @Get('trend')
  trend(@CurrentUser() u: AuthUser, @Query(new ZodValidationPipe(analyticsTrendQuerySchema)) q: AnalyticsTrendQuery, @Req() r: AuthedRequest) {
    return this.svc.trend(u, q, r.ip);
  }

  @Get('top-doctors')
  topDoctors(@CurrentUser() u: AuthUser, @Query(new ZodValidationPipe(topDoctorsQuerySchema)) q: TopDoctorsQuery, @Req() r: AuthedRequest) {
    return this.svc.topDoctors(u, q, r.ip);
  }
}