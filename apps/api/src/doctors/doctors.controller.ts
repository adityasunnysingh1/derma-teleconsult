import { Body, Controller, Get, HttpCode, Post, Req, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { acceptingSchema, doctorRegisterSchema } from '@derma/contracts';
import type { AcceptingInput, DoctorRegisterInput } from '@derma/contracts';
import type { AuthedRequest, AuthUser } from '../auth/auth.types';
import { CurrentUser, Public } from '../auth/decorators';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { DoctorsService } from './doctors.service';

@Controller('doctors')
@UseGuards(RolesGuard)
export class DoctorsController {
  constructor(private readonly doctors: DoctorsService) {}

  @Public()
  @Post('register')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  register(
    @Body(new ZodValidationPipe(doctorRegisterSchema)) body: DoctorRegisterInput,
    @Req() req: AuthedRequest,
  ) {
    return this.doctors.register(body, req.ip);
  }

  @Roles('DOCTOR')
  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.doctors.me(user.id);
  }

  @Roles('DOCTOR')
  @Post('me/accepting')
  @HttpCode(200)
  setAccepting(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(acceptingSchema)) body: AcceptingInput,
    @Req() req: AuthedRequest,
  ) {
    return this.doctors.setAccepting(user.id, body.accepting, req.ip);
  }

  @Roles('DOCTOR')
  @Post('me/resubmit')
  @HttpCode(200)
  resubmit(@CurrentUser() user: AuthUser, @Req() req: AuthedRequest) {
    return this.doctors.resubmit(user.id, req.ip);
  }
}