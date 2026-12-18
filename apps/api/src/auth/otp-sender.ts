import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { maskPhone } from './auth.constants';

export const OTP_SENDER = Symbol('OTP_SENDER');

export interface OtpSender {
  send(phone: string, code: string): Promise<void>;
}

// Dev/staging only: code goes to server logs, never to SMS.
export class ConsoleOtpSender implements OtpSender {
  private readonly logger = new Logger('OtpDev');

  async send(phone: string, code: string): Promise<void> {
    this.logger.warn(`[DEV OTP] ${maskPhone(phone)} code=${code}`);
  }
}

// Fail loudly rather than silently dropping OTPs before MSG91 is wired.
export class UnconfiguredOtpSender implements OtpSender {
  async send(): Promise<void> {
    throw new ServiceUnavailableException({
      code: 'SMS_NOT_CONFIGURED',
      message: 'SMS provider not configured yet',
    });
  }
}