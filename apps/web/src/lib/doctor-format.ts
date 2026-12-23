const STATUS_LABELS: Record<string, string> = {
  BOOKED: 'New',
  ACCEPTED: 'Accepted',
  SCHEDULED: 'Scheduled',
  IN_PROGRESS: 'In progress',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
  NO_SHOW: 'No-show',
  HELD: 'Held',
  EXPIRED: 'Expired',
};

export function statusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status;
}

export type LifecycleAction = 'accept' | 'schedule' | 'start' | 'complete' | 'noShow' | 'cancel';

interface Transition {
  from: string[];
  action: LifecycleAction;
  label: string;
  variant: 'primary' | 'soft' | 'ghost' | 'danger';
  confirm?: string;
}

const TRANSITIONS: Transition[] = [
  { from: ['BOOKED'], action: 'accept', label: 'Accept booking', variant: 'primary' },
  { from: ['ACCEPTED'], action: 'schedule', label: 'Schedule', variant: 'soft' },
  { from: ['ACCEPTED', 'SCHEDULED'], action: 'start', label: 'Start consultation', variant: 'primary' },
  { from: ['IN_PROGRESS'], action: 'complete', label: 'Complete', variant: 'primary' },
  { from: ['SCHEDULED'], action: 'noShow', label: 'Mark no-show', variant: 'ghost', confirm: 'Patient did not join. Mark as no-show?' },
  { from: ['BOOKED', 'ACCEPTED', 'SCHEDULED', 'IN_PROGRESS'], action: 'cancel', label: 'Cancel', variant: 'danger', confirm: 'Cancel this consultation? The patient will be notified.' },
];

export function availableActions(status: string): Transition[] {
  return TRANSITIONS.filter((t) => t.from.includes(status));
}

export function canAssess(status: string): boolean {
  return ['ACCEPTED', 'SCHEDULED', 'IN_PROGRESS', 'COMPLETED'].includes(status);
}

export function canPrescribe(status: string): boolean {
  return ['IN_PROGRESS', 'COMPLETED'].includes(status);
}

export function concernLabel(value: string): string {
  const words = value.replace(/_/g, ' ').toLowerCase().split(' ');
  return words.map((w) => (w ? w.charAt(0).toUpperCase() + w.slice(1) : w)).join(' ');
}

export function formatAnswers(answers: unknown): string | null {
  if (!answers || typeof answers !== 'object' || Array.isArray(answers)) return null;
  const rec = answers as Record<string, unknown>;
  const parts: string[] = [];
  for (const [k, v] of Object.entries(rec)) {
    if (v === null || v === undefined || v === '' || v === false) continue;
    const label = k.replace(/([A-Z])/g, ' $1').replace(/^./, (s) => s.toUpperCase());
    if (typeof v === 'boolean') parts.push(`${label}: Yes`);
    else if (Array.isArray(v)) parts.push(`${label}: ${v.join(', ')}`);
    else parts.push(`${label}: ${String(v)}`);
    if (parts.length >= 8) break;
  }
  return parts.length > 0 ? parts.join(' · ') : null;
}
