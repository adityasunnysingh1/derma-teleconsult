import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import type { AuthUser } from '../auth/auth.types';
import { FollowUpsService } from './followups.service'; // VALUE import: emitDecoratorMetadata needs the class as a DI token.

// FR-25 clock. AuditLog.actorId is a nullable, non-FK uuid (verified on main), so a system
// actor needs no user row and no schema change: the nil uuid is the canonical sentinel.
export const SYSTEM_UUID = '00000000-0000-0000-0000-000000000000';

@Injectable()
export class RemindersScheduler {
  private readonly logger = new Logger(RemindersScheduler.name);

  constructor(
    private readonly followups: FollowUpsService,
    private readonly config: ConfigService,
  ) {}

  /** Hourly prod clock. No-op under tests (can never perturb the e2e suite) and when
   *  REMINDER_CRON_DISABLED=true (ops kill-switch, no redeploy). Errors are swallowed +
   *  logged: a failed tick must not kill the container; the next hour retries, and the
   *  per-appointment atomic claim in dispatchReminders makes any overlap safe. */
  @Cron(CronExpression.EVERY_HOUR, { name: 'reminder-dispatch' })
  async tick() {
    if (this.config.get<'development' | 'test' | 'staging' | 'production'>('NODE_ENV') === 'test') return;
    if (this.config.get<string>('REMINDER_CRON_DISABLED') === 'true') return;
    try {
      return await this.runOnce();
    } catch (e) {
      this.logger.error(`reminder tick failed: ${(e as Error)?.message ?? e}`);
      return { scanned: 0, sent: 0, error: (e as Error)?.message ?? String(e) };
    }
  }

  /** Pure delegation used by tick() and directly unit-tested (no Nest boot, no DB, no timer). */
  runOnce() {
    const actor: AuthUser = { id: SYSTEM_UUID, role: 'ADMIN' };
    return this.followups.dispatchReminders(actor);
  }
}