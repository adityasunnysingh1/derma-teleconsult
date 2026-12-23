import type { ConsultationModeValue } from '@derma/contracts';

const IST_OFFSET_MS = (5 * 60 + 30) * 60_000;
export const HOLD_TTL_MS = 10 * 60_000;

export function istDateStr(nowMs: number = Date.now()): string {
  return new Date(nowMs + IST_OFFSET_MS).toISOString().slice(0, 10);
}

export function addIstDaysStr(base: string, days: number): string {
  const utc = Date.parse(`${base}T00:00:00Z`);
  if (Number.isNaN(utc)) return base;
  return new Date(utc + days * 86_400_000).toISOString().slice(0, 10);
}

export function upcomingIstDates(count: number, nowMs: number = Date.now()): string[] {
  const today = istDateStr(nowMs);
  const out: string[] = [];
  for (let i = 0; i < count; i++) out.push(addIstDaysStr(today, i));
  return out;
}

export function weekdayLabel(dateStr: string): { dow: string; dom: string; mon: string } {
  const utc = Date.parse(`${dateStr}T00:00:00Z`);
  const d = new Date(Number.isNaN(utc) ? 0 : utc);
  return {
    dow: d.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }),
    dom: String(d.getUTCDate()),
    mon: d.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' }),
  };
}

export function formatIstTime(iso: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '--:--';
  return new Date(t).toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true,
  });
}

export function formatIstDateTime(iso: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '';
  return new Date(t).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short',
  });
}

export function countdownMs(expiresAtMs: number, nowMs: number = Date.now()): number {
  return Math.max(0, expiresAtMs - nowMs);
}

export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function formatMoney(paise: number, currency = 'INR'): string {
  const amount = paise / 100;
  try {
    return new Intl.NumberFormat('en-IN', { style: 'currency', currency, maximumFractionDigits: 0 }).format(amount);
  } catch {
    return `${currency === 'INR' ? '₹' : ''}${Math.round(amount)}`;
  }
}

const HOLD_ERRORS: Record<string, string> = {
  SLOT_TAKEN: 'Someone grabbed that slot a heartbeat before you. Pick another.',
  SLOT_UNAVAILABLE: 'That slot just closed. Choose a different time.',
  HOLD_LIMIT: 'You have too many open holds. Release one and try again.',
  FEE_NOT_CONFIGURED: 'This doctor has not set a fee for that mode yet.',
};

const ORDER_ERRORS: Record<string, string> = {
  APPOINTMENT_NOT_HOLDABLE: 'Your hold is no longer active. Pick a fresh slot.',
  HOLD_EXPIRED: 'Your 10-minute hold expired. Pick a new slot to continue.',
  FEE_NOT_CONFIGURED: 'This doctor has not set a fee for that mode yet.',
};

export function mapHoldError(code: string | undefined): string {
  const hit = code ? HOLD_ERRORS[code] : undefined;
  return hit ?? 'Could not reserve that slot. Please try again.';
}

export function mapOrderError(code: string | undefined): string {
  const hit = code ? ORDER_ERRORS[code] : undefined;
  return hit ?? 'Could not start payment. Please try again.';
}

export function pickBookableMode(fees: Array<{ mode: string }>): ConsultationModeValue {
  const modes = fees.map((f) => f.mode);
  if (modes.includes('CHAT')) return 'CHAT';
  if (modes.includes('VIDEO')) return 'VIDEO';
  if (modes.includes('FOLLOW_UP')) return 'FOLLOW_UP';
  return 'CHAT';
}
