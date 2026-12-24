import type { AvailabilityExceptionDto, AvailabilityRuleDto, MinuteWindow } from './practice-api';

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function dayLabel(dow: number): string {
  return DAY_LABELS[dow] ?? `Day ${dow}`;
}

export function minuteToHhmm(minute: number): string {
  const m = Math.max(0, Math.min(1440, Math.floor(minute)));
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return `${String(h).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function hhmmToMinute(value: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const mm = Number(m[2]);
  if (h > 24 || mm > 59) return null;
  const total = h * 60 + mm;
  if (total > 1440) return null;
  return total;
}

export function windowsOverlap(a: MinuteWindow, b: MinuteWindow): boolean {
  return a.startMinute < b.endMinute && b.startMinute < a.endMinute;
}

export function rulesOverlap(a: AvailabilityRuleDto, b: AvailabilityRuleDto): boolean {
  return a.dayOfWeek === b.dayOfWeek && windowsOverlap(a, b);
}

export function ruleWindowError(startMinute: number, endMinute: number, slotMinutes: number): string | null {
  if (!Number.isInteger(startMinute) || startMinute < 0 || startMinute > 1439) return 'Start must be 00:00-23:59.';
  if (!Number.isInteger(endMinute) || endMinute < 1 || endMinute > 1440) return 'End must be 00:01-24:00.';
  if (endMinute <= startMinute) return 'End must be after start.';
  if (!Number.isInteger(slotMinutes) || slotMinutes < 5 || slotMinutes > 120) return 'Slot length must be 5-120 minutes.';
  if (endMinute - startMinute < slotMinutes) return 'Window is shorter than one slot.';
  return null;
}

export function summarizeRule(rule: AvailabilityRuleDto): string {
  const breaks = rule.breaks ?? [];
  return `${dayLabel(rule.dayOfWeek)} ${minuteToHhmm(rule.startMinute)}-${minuteToHhmm(rule.endMinute)} \u00b7 ${rule.slotMinutes} min slots \u00b7 ${breaks.length} break(s)`;
}

export function exceptionDateLabel(ex: AvailabilityExceptionDto): string {
  return ex.date.slice(0, 10);
}

export function summarizeException(ex: AvailabilityExceptionDto): string {
  if (ex.kind === 'HOLIDAY') return `${exceptionDateLabel(ex)} \u00b7 Holiday (closed)`;
  const wins = ex.windows ?? [];
  const parts = wins.map((w) => `${minuteToHhmm(w.startMinute)}-${minuteToHhmm(w.endMinute)}`).join(', ');
  return `${exceptionDateLabel(ex)} \u00b7 Custom hours ${parts}`;
}

export function paiseToRupees(paise: number): number {
  return paise / 100;
}

export function rupeesToPaise(rupees: number): number {
  return Math.round(rupees * 100);
}