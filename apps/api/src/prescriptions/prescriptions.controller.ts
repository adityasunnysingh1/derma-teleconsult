import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Req, UseGuards } from '@nestjs/common';
import { createPrescriptionSchema } from '@derma/contracts';
import type { CreatePrescriptionInput } from '@derma/contracts';
import type { AuthedRequest, AuthUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { PrescriptionsService } from './prescriptions.service';

@Controller()
@UseGuards(RolesGuard)
export class PrescriptionsController {
  constructor(private readonly svc: PrescriptionsService) {}

  @Roles('DOCTOR') @Post('doctors/consultations/:id/prescription') @HttpCode(201)
  create(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodValidationPipe(createPrescriptionSchema)) b: CreatePrescriptionInput, @Req() r: AuthedRequest) { return this.svc.create(u, id, b, r.ip); }

  @Roles('DOCTOR') @Get('doctors/consultations/:id/prescription')
  list(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.svc.listForConsultation(u, id); }

  @Get('prescriptions/:id')
  view(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Req() r: AuthedRequest) { return this.svc.view(u, id, r.ip); }
}