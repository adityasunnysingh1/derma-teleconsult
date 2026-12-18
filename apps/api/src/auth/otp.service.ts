import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { OTP_LIMITS } from '@derma/contracts';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { maskPhone } from './auth.constants';
import { OTP_SENDER, OtpSender } from './otp-sender';

@Injectable()
export class OtpService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
    @Inject(OTP_SENDER) private readonly sender: OtpSender,
  ) {}

  private hash(code: string): string {
    return createHmac('sha256', this.config.getOrThrow<string>('OTP_PEPPER')).update(code).digest('hex');
  }

  async request(phone: string, ip?: string) {
    const now = Date.now();
    const cooldownMs = OTP_LIMITS.RESEND_COOLDOWN_SECONDS * 1000;

    const latest = await this.prisma.otpCode.findFirst({
      where: { phone, purpose: 'LOGIN' },
      orderBy: { createdAt: 'desc' },
    });
    if (latest && now - latest.createdAt.getTime() < cooldownMs) {
      const retryAfterSeconds = Math.ceil((latest.createdAt.getTime() + cooldownMs - now) / 1000);
      throw new HttpException(
        { code: 'OTP_COOLDOWN', message: `Wait ${retryAfterSeconds}s before requesting another OTP`, retryAfterSeconds },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const hourlyCount = await this.prisma.otpCode.count({
      where: { phone, purpose: 'LOGIN', createdAt: { gt: new Date(now - 3600_000) } },
    });
    if (hourlyCount >= OTP_LIMITS.HOURLY_CAP) {
      throw new HttpException(
        { code: 'OTP_RATE_LIMIT', message: 'Too many OTP requests; try again later' },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const devMode = this.config.getOrThrow<boolean>('OTP_DEV_MODE');
    const code = devMode ? OTP_LIMITS.DEV_CODE : randomInt(100000, 1000000).toString();

    await this.prisma.$transaction([
      // Supersede all previous active codes: only the newest OTP is valid.
      this.prisma.otpCode.updateMany({
        where: { phone, purpose: 'LOGIN', consumedAt: null },
        data: { consumedAt: new Date(now) },
      }),
      this.prisma.otpCode.create({
        data: {
          phone,
          purpose: 'LOGIN',
          codeHash: this.hash(code),
          expiresAt: new Date(now + OTP_LIMITS.TTL_SECONDS * 1000),
        },
      }),
    ]);

    await this.sender.send(phone, code);
    await this.audit.log({
      action: 'auth.otp_requested',
      resourceType: 'auth',
      ip,
      metadata: { phone: maskPhone(phone) },
    });

    return {
      expiresInSeconds: OTP_LIMITS.TTL_SECONDS,
      resendAfterSeconds: OTP_LIMITS.RESEND_COOLDOWN_SECONDS,
      devMode,
    };
  }

  async verify(phone: string, code: string, ip?: string): Promise<void> {
    const otp = await this.prisma.otpCode.findFirst({
      where: { phone, purpose: 'LOGIN', consumedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    if (!otp || otp.expiresAt.getTime() < Date.now()) {
      throw new BadRequestException({ code: 'OTP_EXPIRED', message: 'OTP expired; request a new one' });
    }
    if (otp.attempts >= OTP_LIMITS.MAX_ATTEMPTS) {
      throw new BadRequestException({ code: 'OTP_LOCKED', message: 'Too many attempts; request a new OTP' });
    }

    const ok = timingSafeEqual(Buffer.from(this.hash(code), 'utf8'), Buffer.from(otp.codeHash, 'utf8'));
    if (!ok) {
      const updated = await this.prisma.otpCode.update({
        where: { id: otp.id },
        data: { attempts: { increment: 1 } },
      });
      await this.audit.log({
        action: 'auth.otp_failed',
        resourceType: 'auth',
        ip,
        metadata: { phone: maskPhone(phone), attempts: updated.attempts },
      });
      throw new BadRequestException({
        code: 'OTP_INVALID',
        message: 'Incorrect OTP',
        attemptsRemaining: Math.max(0, OTP_LIMITS.MAX_ATTEMPTS - updated.attempts),
      });
    }

    await this.prisma.otpCode.update({ where: { id: otp.id }, data: { consumedAt: new Date() } });
  }
}