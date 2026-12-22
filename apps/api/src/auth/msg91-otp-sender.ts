import { Logger, ServiceUnavailableException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { ConsoleOtpSender, UnconfiguredOtpSender } from './otp-sender';
import type { OtpSender } from './otp-sender';

export interface Msg91Options {
  authKey: string;
  templateId: string;
  otpVar: string;
  baseUrl: string;
  timeoutMs: number;
}

/**
 * FR-01/02 transport. Sends OUR code as a template variable via MSG91's v5 flow API, so we
 * never depend on the provider generating the OTP. baseUrl/otpVar are configurable because
 * the exact endpoint and variable name are properties of the account's template.
 * Never logs or throws the code, the auth key, or the full phone number.
 */
export class Msg91OtpSender implements OtpSender {
  private readonly logger = new Logger('OtpSms');

  constructor(private readonly opts: Msg91Options) {}

  async send(phone: string, code: string): Promise<void> {
    const mobiles = phone.replace(/^\+/, ''); // MSG91 expects 91XXXXXXXXXX, no leading '+'
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), this.opts.timeoutMs);
    let res: Response;
    try {
      res = await fetch(this.opts.baseUrl, {
        method: 'POST',
        headers: { authkey: this.opts.authKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          template_id: this.opts.templateId,
          recipients: [{ mobiles, [this.opts.otpVar]: code }],
        }),
        signal: ctrl.signal,
      });
    } catch {
      throw new ServiceUnavailableException({ code: 'SMS_SEND_FAILED', message: 'SMS provider unreachable' });
    } finally {
      clearTimeout(timer);
    }
    const parsed: unknown = await res.json().catch(() => null);
    const type = (parsed as { type?: string } | null)?.type;
    if (!res.ok || type === 'error') {
      this.logger.error(`MSG91 rejected OTP send (status=${res.status} type=${type ?? 'n/a'})`);
      throw new ServiceUnavailableException({ code: 'SMS_SEND_FAILED', message: 'SMS provider rejected the message' });
    }
  }
}

/** Pure selection so the wiring is unit-testable without booting Nest. */
export function selectOtpSender(config: ConfigService): OtpSender {
  if (config.getOrThrow<boolean>('OTP_DEV_MODE')) return new ConsoleOtpSender();
  const authKey = config.get<string>('MSG91_AUTH_KEY');
  const templateId = config.get<string>('MSG91_TEMPLATE_ID');
  if (!authKey || !templateId) return new UnconfiguredOtpSender();
  return new Msg91OtpSender({
    authKey,
    templateId,
    otpVar: config.get<string>('MSG91_OTP_VAR') ?? 'OTP',
    baseUrl: config.get<string>('MSG91_BASE_URL') ?? 'https://control.msg91.com/api/v5/flow/',
    timeoutMs: 8000,
  });
}