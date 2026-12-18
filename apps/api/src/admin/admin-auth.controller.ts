import { Body, Controller, HttpCode, Post, Req, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { adminLoginSchema, totpCodeSchema } from '@derma/contracts';
import type { AdminLoginInput, TotpCodeInput } from '@derma/contracts';
import type { AuthedRequest, AuthUser } from '../auth/auth.types';
import { CurrentUser, Public } from '../auth/decorators';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { AdminAuthService } from './admin-auth.service';

@Controller('admin/auth')
@UseGuards(RolesGuard)
export class AdminAuthController {
  constructor(private readonly svc: AdminAuthService) {}

  @Public()
  @Post('login')
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  login(@Body(new ZodValidationPipe(adminLoginSchema)) body: AdminLoginInput, @Req() req: AuthedRequest) {
    return this.svc.login(body.email, body.password, body.totpCode, req.ip);
  }

  @Roles('ADMIN')
  @Post('totp/setup')
  @HttpCode(200)
  setup(@CurrentUser() user: AuthUser) {
    return this.svc.totpSetup(user.id);
  }

  @Roles('ADMIN')
  @Post('totp/confirm')
  @HttpCode(200)
  confirm(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(totpCodeSchema)) body: TotpCodeInput,
    @Req() req: AuthedRequest,
  ) {
    return this.svc.totpConfirm(user.id, body.code, req.ip);
  }
}