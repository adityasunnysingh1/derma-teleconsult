import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  UseGuards,
  Query
} from '@nestjs/common';
import {
  cancelSchema,
  recordAssessmentSchema,
  doctorQueueQuerySchema
} from '@derma/contracts';
import type {
  CancelInput,
  RecordAssessmentInput,
  DoctorQueueQuery
} from '@derma/contracts';
import type { AuthedRequest, AuthUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { ConsultationsService } from './consultations.service';

@Controller()
@UseGuards(RolesGuard)
export class ConsultationsController {
  constructor(private readonly svc: ConsultationsService) {}

  @Roles('DOCTOR') @Post('doctors/consultations/:id/accept') @HttpCode(200)
  accept(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Req() r: AuthedRequest) { return this.svc.accept(u, id, r.ip); }

  @Roles('DOCTOR') @Post('doctors/consultations/:id/schedule') @HttpCode(200)
  schedule(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Req() r: AuthedRequest) { return this.svc.schedule(u, id, r.ip); }

  @Roles('DOCTOR') @Post('doctors/consultations/:id/start') @HttpCode(200)
  start(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Req() r: AuthedRequest) { return this.svc.start(u, id, r.ip); }

  @Roles('DOCTOR') @Post('doctors/consultations/:id/complete') @HttpCode(200)
  complete(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Req() r: AuthedRequest) { return this.svc.complete(u, id, r.ip); }

  @Roles('DOCTOR') @Post('doctors/consultations/:id/no-show') @HttpCode(200)
  noShow(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Req() r: AuthedRequest) { return this.svc.markNoShow(u, id, r.ip); }

  @Roles('DOCTOR') @Post('doctors/consultations/:id/cancel') @HttpCode(200)
  cancelByDoctor(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodValidationPipe(cancelSchema)) b: CancelInput, @Req() r: AuthedRequest) { return this.svc.cancelByDoctor(u, id, b, r.ip); }

  @Roles('DOCTOR') @Patch('doctors/consultations/:id/assessment') @HttpCode(200)
  assessment(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodValidationPipe(recordAssessmentSchema)) b: RecordAssessmentInput, @Req() r: AuthedRequest) { return this.svc.recordAssessment(u, id, b, r.ip); }

  @Roles('DOCTOR') @Get('doctors/consultations/:id/case')
  caseView(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Req() r: AuthedRequest) { return this.svc.caseView(u, id, r.ip); }

  @Roles('PATIENT') @Post('appointments/:id/cancel') @HttpCode(200)
  cancelByPatient(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodValidationPipe(cancelSchema)) b: CancelInput, @Req() r: AuthedRequest) { return this.svc.cancelByPatient(u, id, b, r.ip); }

  @Roles('DOCTOR')
  @Get('doctors/me/queue')
  queue(
    @CurrentUser() user: AuthUser,
    @Query(new ZodValidationPipe(doctorQueueQuerySchema)) query: DoctorQueueQuery,
  ) {
    return this.svc.doctorQueue(user, query);
  }
}
