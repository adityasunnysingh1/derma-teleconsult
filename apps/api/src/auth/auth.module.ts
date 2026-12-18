import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { UsersModule } from '../users/users.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { OtpService } from './otp.service';
import { ConsoleOtpSender, OTP_SENDER, UnconfiguredOtpSender } from './otp-sender';

@Module({
  imports: [UsersModule],
  controllers: [AuthController],
  providers: [
    AuthService,
    OtpService,
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    {
      provide: OTP_SENDER,
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        config.getOrThrow<boolean>('OTP_DEV_MODE') ? new ConsoleOtpSender() : new UnconfiguredOtpSender(),
    },
  ],
  exports: [AuthService],
})
export class AuthModule {}