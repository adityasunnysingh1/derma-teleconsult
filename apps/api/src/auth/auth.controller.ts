import { Body, Controller, Get, HttpCode, Post, Req } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  logoutSchema,
  otpRequestSchema,
  otpVerifySchema,
  refreshSchema,
  registerSchema,
} from '@derma/contracts';
import type { OtpRequestInput, OtpVerifyInput, RefreshInput, RegisterInput } from '@derma/contracts';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { AuthService } from './auth.service';
import type { AuthedRequest, AuthUser } from './auth.types';
import { CurrentUser, Public } from './decorators';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post('otp/request')
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  requestOtp(@Body(new ZodValidationPipe(otpRequestSchema)) body: OtpRequestInput, @Req() req: AuthedRequest) {
    return this.auth.requestOtp(body.phone, req.ip);
  }

  @Public()
  @Post('otp/verify')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  verifyOtp(@Body(new ZodValidationPipe(otpVerifySchema)) body: OtpVerifyInput, @Req() req: AuthedRequest) {
    return this.auth.verifyOtp(body.phone, body.code, req.ip);
  }

  @Public()
  @Post('register')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  register(@Body(new ZodValidationPipe(registerSchema)) body: RegisterInput, @Req() req: AuthedRequest) {
    const { registrationToken, ...profile } = body;
    return this.auth.register(registrationToken, profile, req.ip);
  }

  @Public()
  @Post('refresh')
  @HttpCode(200)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  refresh(@Body(new ZodValidationPipe(refreshSchema)) body: RefreshInput, @Req() req: AuthedRequest) {
    return this.auth.refresh(body.refreshToken, req.ip);
  }

  @Public()
  @Post('logout')
  @HttpCode(200)
  logout(@Body(new ZodValidationPipe(logoutSchema)) body: RefreshInput, @Req() req: AuthedRequest) {
    return this.auth.logout(body.refreshToken, req.ip);
  }

  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.auth.me(user.id);
  }
}