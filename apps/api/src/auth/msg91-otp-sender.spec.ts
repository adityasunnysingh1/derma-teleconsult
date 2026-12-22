import type { ConfigService } from '@nestjs/config';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Msg91OtpSender, selectOtpSender } from './msg91-otp-sender';
import { ConsoleOtpSender, UnconfiguredOtpSender } from './otp-sender';

const KEY = 'test-auth-key-0123456789';
const CODE = '424242';
const PHONE = '+919876543210';

function cfg(values: Record<string, unknown>) {
  return {
    get: (k: string) => values[k],
    getOrThrow: (k: string) => {
      if (!(k in values)) throw new Error('missing ' + k);
      return values[k];
    },
  } as unknown as ConfigService;
}
const opts = { authKey: KEY, templateId: 'tpl-1', otpVar: 'OTP', baseUrl: 'https://example.invalid/flow', timeoutMs: 500 };

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('selectOtpSender', () => {
  it('dev mode always uses the console sender, even when creds exist', () => {
    const s = selectOtpSender(cfg({ OTP_DEV_MODE: true, MSG91_AUTH_KEY: KEY, MSG91_TEMPLATE_ID: 'tpl-1' }));
    expect(s).toBeInstanceOf(ConsoleOtpSender);
  });
  it('without creds and not in dev mode it fails loudly rather than dropping OTPs', () => {
    expect(selectOtpSender(cfg({ OTP_DEV_MODE: false }))).toBeInstanceOf(UnconfiguredOtpSender);
  });
  it('with creds and not in dev mode it uses MSG91', () => {
    const s = selectOtpSender(cfg({ OTP_DEV_MODE: false, MSG91_AUTH_KEY: KEY, MSG91_TEMPLATE_ID: 'tpl-1' }));
    expect(s).toBeInstanceOf(Msg91OtpSender);
  });
});

describe('Msg91OtpSender.send', () => {
  it('posts our code as the template variable, strips the + from the mobile, and sends authkey', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ type: 'success' }) });
    vi.stubGlobal('fetch', fetchMock);
    await new Msg91OtpSender(opts).send(PHONE, CODE);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(opts.baseUrl);
    expect((init.headers as Record<string, string>).authkey).toBe(KEY);
    const body = JSON.parse(String(init.body)) as { template_id: string; recipients: Array<Record<string, string>> };
    expect(body.template_id).toBe('tpl-1');
    expect(body.recipients).toEqual([{ mobiles: '919876543210', OTP: CODE }]);
  });

  it('honours a custom variable name and endpoint (account-specific template)', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ type: 'success' }) });
    vi.stubGlobal('fetch', fetchMock);
    await new Msg91OtpSender({ ...opts, otpVar: 'var1', baseUrl: 'https://other.invalid/api' }).send(PHONE, CODE);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://other.invalid/api');
    const body = JSON.parse(String(init.body)) as { recipients: Array<Record<string, string>> };
    expect(body.recipients).toEqual([{ mobiles: '919876543210', var1: CODE }]);
  });

  it('throws SMS_SEND_FAILED on a non-2xx response', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 401, json: async () => ({ type: 'error' }) }));
    await expect(new Msg91OtpSender(opts).send(PHONE, CODE)).rejects.toMatchObject({ response: { code: 'SMS_SEND_FAILED' } });
  });

  it('throws SMS_SEND_FAILED when the provider returns 200 with type=error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ type: 'error', message: 'bad template' }) }));
    await expect(new Msg91OtpSender(opts).send(PHONE, CODE)).rejects.toMatchObject({ response: { code: 'SMS_SEND_FAILED' } });
  });

  it('never leaks the code or the auth key when the provider is unreachable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('socket hang up')));
    let caught: unknown;
    try { await new Msg91OtpSender(opts).send(PHONE, CODE); } catch (e) { caught = e; }
    const serialised = JSON.stringify(caught);
    expect(serialised).toContain('SMS_SEND_FAILED');
    expect(serialised).not.toContain(CODE);
    expect(serialised).not.toContain(KEY);
  });
});