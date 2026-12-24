import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, api, clearTokens, getAccessToken, hasSession, setTokens } from './api';

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('api client single-flight refresh', () => {
  beforeEach(() => {
    clearTokens();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    clearTokens();
  });

  it('refreshes once for concurrent 401s and retries both requests', async () => {
    setTokens({ accessToken: 'a1', refreshToken: 'r1' });
    let refreshCalls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
        const url = String(input);
        if (url.endsWith('/auth/refresh')) {
          refreshCalls += 1;
          return json(200, { accessToken: 'a2', refreshToken: 'r2' });
        }
        const headers = (init?.headers ?? {}) as Record<string, string>;
        if (headers.Authorization === 'Bearer a2') return json(200, { ok: true });
        return json(401, { message: 'expired' });
      }),
    );

    const [x, y] = await Promise.all([api<{ ok: boolean }>('/x'), api<{ ok: boolean }>('/y')]);
    expect(x.ok).toBe(true);
    expect(y.ok).toBe(true);
    expect(refreshCalls).toBe(1);
    expect(getAccessToken()).toBe('a2');
  });

  it('clears the session when refresh fails', async () => {
    setTokens({ accessToken: 'a1', refreshToken: 'r1' });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (): Promise<Response> => json(401, { message: 'expired' })),
    );
    await expect(api('/x')).rejects.toBeInstanceOf(ApiError);
    expect(hasSession()).toBe(false);
    expect(getAccessToken()).toBeNull();
  });
});
