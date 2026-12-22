import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { UsersModule } from '../users/users.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { selectOtpSender } from './msg91-otp-sender';
import { OtpService } from './otp.service';
import { OTP_SENDER } from './otp-sender';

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
      // dev/test -> console; configured -> MSG91; otherwise fail loudly (SMS_NOT_CONFIGURED).
      useFactory: (config: ConfigService) => selectOtpSender(config),
    },
  ],
  exports: [AuthService],
})
export class AuthModule {}