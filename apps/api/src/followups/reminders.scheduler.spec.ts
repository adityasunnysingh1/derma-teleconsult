import { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import { RemindersScheduler, SYSTEM_UUID } from './reminders.scheduler';
import type { FollowUpsService } from './followups.service';

// Instantiated with `new`, so the @Cron metadata is inert (no ScheduleModule registry, no
// timer, no Nest boot, no DB). The mock is held in a typed local so matcher calls type-check.
function fakeConfig(values: Record<string, string | undefined>) {
  return { get: (k: string): string | undefined => values[k] } as unknown as ConfigService;
}

describe('RemindersScheduler (unit, no DB / no timer)', () => {
  it('runOnce delegates to dispatchReminders with the synthetic SYSTEM ADMIN actor and returns its result', async () => {
    const sentinel = { scanned: 3, sent: 2, windowHours: 24 };
    const dispatch = vi.fn().mockResolvedValue(sentinel);
    const followups = { dispatchReminders: dispatch } as unknown as FollowUpsService;
    const out = await new RemindersScheduler(followups, fakeConfig({ NODE_ENV: 'production' })).runOnce();
    expect(out).toBe(sentinel);
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenCalledWith({ id: SYSTEM_UUID, role: 'ADMIN' });
  });

  it('tick is a no-op under NODE_ENV=test (never perturbs the e2e suite)', async () => {
    const dispatch = vi.fn();
    const followups = { dispatchReminders: dispatch } as unknown as FollowUpsService;
    const out = await new RemindersScheduler(followups, fakeConfig({ NODE_ENV: 'test' })).tick();
    expect(out).toBeUndefined();
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('tick is a no-op when REMINDER_CRON_DISABLED=true, but dispatches otherwise', async () => {
    const offDispatch = vi.fn();
    await new RemindersScheduler({ dispatchReminders: offDispatch } as unknown as FollowUpsService, fakeConfig({ NODE_ENV: 'production', REMINDER_CRON_DISABLED: 'true' })).tick();
    expect(offDispatch).not.toHaveBeenCalled();
    const onDispatch = vi.fn().mockResolvedValue({ scanned: 0, sent: 0, windowHours: 24 });
    const res = await new RemindersScheduler({ dispatchReminders: onDispatch } as unknown as FollowUpsService, fakeConfig({ NODE_ENV: 'production' })).tick();
    expect(onDispatch).toHaveBeenCalledTimes(1);
    expect(res).toMatchObject({ scanned: 0, sent: 0 });
  });

  it('tick swallows a failing dispatch (logs, does not reject, so the container survives)', async () => {
    const dispatch = vi.fn().mockRejectedValue(new Error('db down'));
    const res = await new RemindersScheduler({ dispatchReminders: dispatch } as unknown as FollowUpsService, fakeConfig({ NODE_ENV: 'production' })).tick();
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(res).toMatchObject({ scanned: 0, sent: 0, error: 'db down' });
  });
});