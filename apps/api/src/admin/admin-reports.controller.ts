import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import { createReportSchema, reportCompleteSchema, reportFailSchema, reportListQuerySchema } from '@derma/contracts';
import type { CreateReportInput, ReportCompleteInput, ReportFailInput, ReportListQuery } from '@derma/contracts';
import type { AuthedRequest, AuthUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { AdminReportsService } from './admin-reports.service';

@Controller('admin/reports')
@UseGuards(RolesGuard)
@Roles('ADMIN')
export class AdminReportsController {
  constructor(private readonly svc: AdminReportsService) {}

  @Post()
  @HttpCode(201)
  create(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(createReportSchema)) body: CreateReportInput,
    @Req() req: AuthedRequest,
  ) {
    return this.svc.create(user, body, req.ip);
  }

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query(new ZodValidationPipe(reportListQuerySchema)) query: ReportListQuery,
    @Req() req: AuthedRequest,
  ) {
    return this.svc.list(user, query, req.ip);
  }

  @Get(':id')
  get(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthedRequest,
  ) {
    return this.svc.get(user, id, req.ip);
  }

  @Post(':id/start')
  @HttpCode(200)
  start(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthedRequest,
  ) {
    return this.svc.start(user, id, req.ip);
  }

  @Post(':id/complete')
  @HttpCode(200)
  complete(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(reportCompleteSchema)) body: ReportCompleteInput,
    @Req() req: AuthedRequest,
  ) {
    return this.svc.complete(user, id, body, req.ip);
  }

  @Post(':id/fail')
  @HttpCode(200)
  fail(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(reportFailSchema)) body: ReportFailInput,
    @Req() req: AuthedRequest,
  ) {
    return this.svc.fail(user, id, body, req.ip);
  }
}
