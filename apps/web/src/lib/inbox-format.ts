export type Tone = 'info' | 'success' | 'alert';

interface TemplateMeta {
  emoji: string;
  title: string;
  tone: Tone;
}

const TEMPLATE_COPY: Record<string, TemplateMeta> = {
  'booking.confirmed.patient': { emoji: '✅', title: 'Booking confirmed', tone: 'success' },
  'booking.confirmed.doctor': { emoji: '📅', title: 'New booking', tone: 'info' },
  'payment.failed.patient': { emoji: '⚠️', title: 'Payment failed', tone: 'alert' },
  'payment.refunded.patient': { emoji: '💸', title: 'Refund issued', tone: 'success' },
  'consultation.accepted.patient': { emoji: '🩺', title: 'Doctor accepted', tone: 'success' },
  'consultation.started.patient': { emoji: '💬', title: 'Consultation started', tone: 'info' },
  'consultation.completed.patient': { emoji: '🎉', title: 'Consultation completed', tone: 'success' },
  'consultation.cancelled.patient': { emoji: '❌', title: 'Consultation cancelled', tone: 'alert' },
  'consultation.cancelled.doctor': { emoji: '❌', title: 'Cancellation received', tone: 'alert' },
  'prescription.ready.patient': { emoji: '📝', title: 'Prescription ready', tone: 'success' },
  'consultation.inperson.patient': { emoji: '🏥', title: 'In-person visit advised', tone: 'alert' },
  'chat.message.patient': { emoji: '💬', title: 'New message', tone: 'info' },
  'chat.message.doctor': { emoji: '💬', title: 'New message', tone: 'info' },
  'chat.images_requested.patient': { emoji: '📷', title: 'Photos requested', tone: 'info' },
  'review.received.doctor': { emoji: '⭐', title: 'New review', tone: 'success' },
  'followup.booked.doctor': { emoji: '🔁', title: 'Follow-up booked', tone: 'info' },
  'consultation.reminder.patient': { emoji: '⏰', title: 'Consultation reminder', tone: 'info' },
  'consultation.reminder.doctor': { emoji: '⏰', title: 'Consultation reminder', tone: 'info' },
  'followup.reminder.patient': { emoji: '⏰', title: 'Follow-up reminder', tone: 'info' },
  'followup.reminder.doctor': { emoji: '⏰', title: 'Follow-up reminder', tone: 'info' },
};

const AUDIENCE = new Set(['patient', 'doctor', 'admin', 'support']);

function prettify(template: string): string {
  const words = template.split('.').filter((p) => p && !AUDIENCE.has(p.toLowerCase()));
  const s = words.join(' ').replace(/[_-]+/g, ' ').trim();
  if (!s) return 'Notification';
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function resolveTemplate(template: string): TemplateMeta {
  return TEMPLATE_COPY[template] ?? { emoji: '🔔', title: prettify(template), tone: 'info' };
}

export function relativeTime(iso: string, now: number = Date.now()): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '';
  const diff = t - now;
  const abs = Math.abs(diff);
  const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  const sec = 1000;
  const min = 60 * sec;
  const hr = 60 * min;
  const day = 24 * hr;
  const week = 7 * day;
  const month = 30 * day;
  const year = 365 * day;
  if (abs < min) return rtf.format(Math.round(diff / sec), 'second');
  if (abs < hr) return rtf.format(Math.round(diff / min), 'minute');
  if (abs < day) return rtf.format(Math.round(diff / hr), 'hour');
  if (abs < week) return rtf.format(Math.round(diff / day), 'day');
  if (abs < month) return rtf.format(Math.round(diff / week), 'week');
  if (abs < year) return rtf.format(Math.round(diff / month), 'month');
  return rtf.format(Math.round(diff / year), 'year');
}

const TEXT_KEYS = ['message', 'title', 'summary', 'doctorName', 'doctor', 'patientName', 'reason', 'note', 'specialization', 'diagnosis'];
const DATE_KEYS = ['startsAt', 'scheduledAt', 'completedAt', 'followUpAt', 'date', 'at'];
const MONEY_KEYS = ['amountPaise', 'amount', 'refundPaise', 'feePaise'];

function asRecord(p: unknown): Record<string, unknown> | null {
  if (p && typeof p === 'object' && !Array.isArray(p)) return p as Record<string, unknown>;
  return null;
}

function fmtMoney(v: unknown): string | null {
  if (typeof v === 'number' && Number.isFinite(v)) return `₹${(v / 100).toFixed(0)}`;
  if (typeof v === 'string' && /^\d+$/.test(v)) return `₹${(Number(v) / 100).toFixed(0)}`;
  return null;
}

function fmtDate(v: unknown): string | null {
  if (typeof v === 'string') {
    const t = Date.parse(v);
    if (!Number.isNaN(t)) return new Date(t).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
  }
  return null;
}

export function formatPayloadBody(payload: unknown): string | null {
  const rec = asRecord(payload);
  if (!rec) return null;
  const bits: string[] = [];
  for (const k of TEXT_KEYS) {
    const v = rec[k];
    if (typeof v === 'string' && v.trim()) bits.push(v.trim());
  }
  for (const k of DATE_KEYS) {
    const f = fmtDate(rec[k]);
    if (f) bits.push(f);
  }
  for (const k of MONEY_KEYS) {
    const f = fmtMoney(rec[k]);
    if (f) bits.push(f);
  }
  if (bits.length === 0) return null;
  return Array.from(new Set(bits)).slice(0, 4).join(' · ');
}
