export const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined) ?? '/api/v1';

export const API_ORIGIN = API_BASE.startsWith('http') ? new URL(API_BASE).origin : '';
export class ApiError extends Error {
  readonly status: number;
  readonly code: string | undefined;
  constructor(status: number, message: string, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
}

const STORAGE_KEY = 'derma.refreshToken';
let accessToken: string | null = null;
let refreshToken: string | null = null;
let refreshInFlight: Promise<TokenPair> | null = null;

function storage(): Storage | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch {
    return null;
  }
}

function emitSessionCleared(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('derma:session-cleared'));
}

export function loadStoredRefreshToken(): void {
  refreshToken = storage()?.getItem(STORAGE_KEY) ?? null;
}

export function setTokens(pair: TokenPair): void {
  accessToken = pair.accessToken;
  refreshToken = pair.refreshToken;
  storage()?.setItem(STORAGE_KEY, pair.refreshToken);
}

export function clearTokens(): void {
  accessToken = null;
  refreshToken = null;
  storage()?.removeItem(STORAGE_KEY);
  emitSessionCleared();
}

export function getAccessToken(): string | null {
  return accessToken;
}

export function getRefreshToken(): string | null {
  return refreshToken;
}

export function hasSession(): boolean {
  return refreshToken !== null;
}

async function parseError(res: Response): Promise<ApiError> {
  let message = res.statusText || 'Request failed';
  let code: string | undefined;
  try {
    const body: unknown = await res.json();
    if (body && typeof body === 'object') {
      const rec = body as Record<string, unknown>;
      if (typeof rec.message === 'string') {
        message = rec.message;
      } else if (Array.isArray(rec.message)) {
        const first: unknown = rec.message[0];
        if (typeof first === 'string') message = first;
      }
      if (typeof rec.code === 'string') code = rec.code;
    }
  } catch {
    // non-JSON body
  }
  return new ApiError(res.status, message, code);
}

async function doRefresh(): Promise<TokenPair> {
  const token = refreshToken;
  if (!token) throw new ApiError(401, 'No session');
  const res = await fetch(`${API_BASE}/auth/refresh`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refreshToken: token }),
  });
  if (!res.ok) {
    clearTokens();
    throw await parseError(res);
  }
  const pair = (await res.json()) as TokenPair;
  setTokens(pair);
  return pair;
}

function refreshOnce(): Promise<TokenPair> {
  refreshInFlight ??= doRefresh().finally(() => {
    refreshInFlight = null;
  });
  return refreshInFlight;
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
  auth?: boolean;
}

export async function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, signal, auth = true } = options;
  const execute = (token: string | null): Promise<Response> => {
    const headers: Record<string, string> = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (auth && token) headers.Authorization = `Bearer ${token}`;
    return fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
  };

  let res = await execute(auth ? accessToken : null);
  if (res.status === 401 && auth && refreshToken) {
    try {
      const pair = await refreshOnce();
      res = await execute(pair.accessToken);
    } catch {
      throw new ApiError(401, 'Session expired. Please log in again.');
    }
  }
  if (!res.ok) throw await parseError(res);
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

// Authenticated binary fetch (attachment content is auth-guarded + no-store).
export async function apiBlob(path: string, signal?: AbortSignal): Promise<Blob> {
  const execute = (token: string | null): Promise<Response> =>
    fetch(`${API_BASE}${path}`, {
      method: 'GET',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      signal,
    });

  let res = await execute(accessToken);
  if (res.status === 401 && refreshToken) {
    try {
      const pair = await refreshOnce();
      res = await execute(pair.accessToken);
    } catch {
      throw new ApiError(401, 'Session expired. Please log in again.');
    }
  }
  if (!res.ok) throw await parseError(res);
  return res.blob();
}

// Authenticated multipart POST; response is parsed JSON (MsgDto).
export async function apiForm<T>(path: string, form: FormData, signal?: AbortSignal): Promise<T> {
  const execute = (token: string | null): Promise<Response> =>
    fetch(`${API_BASE}${path}`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: form,
      signal,
    });

  let res = await execute(accessToken);
  if (res.status === 401 && refreshToken) {
    try {
      const pair = await refreshOnce();
      res = await execute(pair.accessToken);
    } catch {
      throw new ApiError(401, 'Session expired. Please log in again.');
    }
  }
  if (!res.ok) throw await parseError(res);
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}
