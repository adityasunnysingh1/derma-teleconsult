import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Req, UseGuards } from '@nestjs/common';
import { availabilityExceptionSchema, availabilityRuleSchema } from '@derma/contracts';
import type { AvailabilityExceptionInput, AvailabilityRuleInput } from '@derma/contracts';
import type { AuthedRequest, AuthUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { AvailabilityService } from './availability.service';

@Controller('doctors/me/availability')
@UseGuards(RolesGuard)
@Roles('DOCTOR')
export class AvailabilityController {
  constructor(private readonly svc: AvailabilityService) {}

  @Get('rules')
  listRules(@CurrentUser() user: AuthUser) {
    return this.svc.listRules(user.id);
  }

  @Post('rules')
  createRule(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(availabilityRuleSchema)) body: AvailabilityRuleInput,
    @Req() req: AuthedRequest,
  ) {
    return this.svc.createRule(user.id, body, req.ip);
  }

  @Delete('rules/:id')
  @HttpCode(200)
  deleteRule(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    return this.svc.deleteRule(user.id, id, req.ip);
  }

  @Get('exceptions')
  listExceptions(@CurrentUser() user: AuthUser) {
    return this.svc.listExceptions(user.id);
  }

  @Post('exceptions')
  @HttpCode(200)
  setException(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(availabilityExceptionSchema)) body: AvailabilityExceptionInput,
    @Req() req: AuthedRequest,
  ) {
    return this.svc.setException(user.id, body, req.ip);
  }

  @Delete('exceptions/:id')
  @HttpCode(200)
  deleteException(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    return this.svc.deleteException(user.id, id, req.ip);
  }
}