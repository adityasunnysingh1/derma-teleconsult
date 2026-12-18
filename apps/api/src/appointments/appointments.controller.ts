import { Body, Controller, HttpCode, Param, ParseUUIDPipe, Post, Req, UseGuards } from '@nestjs/common';
import { holdSchema } from '@derma/contracts';
import type { HoldInput } from '@derma/contracts';
import type { AuthedRequest, AuthUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { AppointmentsService } from './appointments.service';

@Controller('appointments')
@UseGuards(RolesGuard)
@Roles('PATIENT')
export class AppointmentsController {
  constructor(private readonly svc: AppointmentsService) {}

  @Post('hold')
  hold(@CurrentUser() user: AuthUser, @Body(new ZodValidationPipe(holdSchema)) body: HoldInput, @Req() req: AuthedRequest) {
    return this.svc.hold(user.id, body, req.ip);
  }

  @Post(':id/release')
  @HttpCode(200)
  release(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    return this.svc.release(id, user.id, req.ip);
  }
}