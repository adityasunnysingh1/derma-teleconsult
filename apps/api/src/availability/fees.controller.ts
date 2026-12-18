import { Body, Controller, Get, HttpCode, Put, Req, UseGuards } from '@nestjs/common';
import { feesSchema } from '@derma/contracts';
import type { FeesInput } from '@derma/contracts';
import type { AuthedRequest, AuthUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { AvailabilityService } from './availability.service';

@Controller('doctors/me/fees')
@UseGuards(RolesGuard)
@Roles('DOCTOR')
export class FeesController {
  constructor(private readonly svc: AvailabilityService) {}

  @Get()
  get(@CurrentUser() user: AuthUser) {
    return this.svc.getFees(user.id);
  }

  @Put()
  @HttpCode(200)
  set(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(feesSchema)) body: FeesInput,
    @Req() req: AuthedRequest,
  ) {
    return this.svc.setFees(user.id, body, req.ip);
  }
}