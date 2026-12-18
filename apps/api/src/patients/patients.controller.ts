import { Body, Controller, Get, HttpCode, Patch, Req, UseGuards } from '@nestjs/common';
import { patientProfileUpdateSchema } from '@derma/contracts';
import type { PatientProfileUpdateInput } from '@derma/contracts';
import type { AuthedRequest, AuthUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { PatientsService } from './patients.service';

@Controller('patients')
@UseGuards(RolesGuard)
@Roles('PATIENT')
export class PatientsController {
  constructor(private readonly svc: PatientsService) {}

  @Get('me')
  me(@CurrentUser() user: AuthUser, @Req() req: AuthedRequest) {
    return this.svc.me(user.id, req.ip);
  }

  @Patch('me')
  @HttpCode(200)
  update(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(patientProfileUpdateSchema)) body: PatientProfileUpdateInput,
    @Req() req: AuthedRequest,
  ) {
    return this.svc.update(user.id, body, req.ip);
  }
}