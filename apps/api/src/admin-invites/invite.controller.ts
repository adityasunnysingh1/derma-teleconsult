import { Body, Controller, Delete, Get, HttpCode, Param, Post, Req } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Public, CurrentUser } from '../auth/decorators';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import type { AuthedRequest, AuthUser } from '../auth/auth.types';
import { InviteService } from './invite.service';
import { createInviteSchema, CreateInviteInput, redeemInviteSchema, RedeemInviteInput, setAdminRoleSchema, SetAdminRoleInput } from './dto/invite.dto';

@Controller('admin/invites')
export class InviteAdminController {
  constructor(private readonly svc: InviteService) {}
  @Post() @HttpCode(201) @Throttle({ default: { limit: 10, ttl: 60_000 } })
  create(@Body(new ZodValidationPipe(createInviteSchema)) body: CreateInviteInput, @CurrentUser() user: AuthUser, @Req() req: AuthedRequest) { return this.svc.mint(user.id, body, req.ip); }
  @Get() list(@CurrentUser() user: AuthUser) { return this.svc.listInvites(user.id); }
  @Delete(':id') @HttpCode(204) revoke(@Param('id') id: string, @CurrentUser() user: AuthUser, @Req() req: AuthedRequest) { return this.svc.revoke(id, user.id, req.ip); }
}

@Controller('admin')
export class AdminRosterController {
  constructor(private readonly svc: InviteService) {}
  @Get('admins') listAdmins(@CurrentUser() user: AuthUser) { return this.svc.listAdmins(user.id); }
  @Post('admins/:id/role') @HttpCode(200) setRole(@Param('id') id: string, @Body(new ZodValidationPipe(setAdminRoleSchema)) body: SetAdminRoleInput, @CurrentUser() user: AuthUser, @Req() req: AuthedRequest) { return this.svc.setRole(id, body.role, user.id, req.ip); }
  @Post('admins/:id/suspend') @HttpCode(200) suspend(@Param('id') id: string, @CurrentUser() user: AuthUser, @Req() req: AuthedRequest) { return this.svc.setStatus(id, 'SUSPENDED', user.id, req.ip); }
  @Post('admins/:id/reactivate') @HttpCode(200) reactivate(@Param('id') id: string, @CurrentUser() user: AuthUser, @Req() req: AuthedRequest) { return this.svc.setStatus(id, 'ACTIVE', user.id, req.ip); }
}

@Controller('admin/invites')
export class InviteRedeemController {
  constructor(private readonly svc: InviteService) {}
  @Public() @Post('redeem') @HttpCode(200) @Throttle({ default: { limit: 5, ttl: 60_000 } })
  redeem(@Body(new ZodValidationPipe(redeemInviteSchema)) body: RedeemInviteInput, @Req() req: AuthedRequest) { return this.svc.redeem(body, req.ip); }
}