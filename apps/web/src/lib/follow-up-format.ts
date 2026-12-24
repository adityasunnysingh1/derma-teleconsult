import type { FollowUpItem } from './care-api';

export interface FollowUpGroups {
  upcoming: FollowUpItem[];
  past: FollowUpItem[];
}

export interface FollowUpPageInfo {
  totalPages: number;
  canPrev: boolean;
  canNext: boolean;
  start: number;
  end: number;
}

const TERMINAL_STATUSES = new Set([
  'COMPLETED',
  'CANCELLED',
  'NO_SHOW',
  'EXPIRED',
]);

const STATUS_LABELS: Record<string, string> = {
  HELD: 'Held',
  BOOKED: 'Booked',
  ACCEPTED: 'Accepted',
  SCHEDULED: 'Scheduled',
  IN_PROGRESS: 'In progress',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
  NO_SHOW: 'No-show',
  EXPIRED: 'Expired',
};

export function isTerminalFollowUpStatus(status: string): boolean {
  return TERMINAL_STATUSES.has(status);
}

export function followUpStatusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status;
}

function startsAtMs(item: FollowUpItem): number {
  return Date.parse(item.startsAt);
}

function byStartsAtAsc(a: FollowUpItem, b: FollowUpItem): number {
  const at = startsAtMs(a);
  const bt = startsAtMs(b);

  if (at !== bt) {
    return at - bt;
  }

  return a.id.localeCompare(b.id);
}

function byStartsAtDesc(a: FollowUpItem, b: FollowUpItem): number {
  const at = startsAtMs(a);
  const bt = startsAtMs(b);

  if (at !== bt) {
    return bt - at;
  }

  return a.id.localeCompare(b.id);
}

export function groupFollowUps(items: FollowUpItem[], nowIso?: string): FollowUpGroups {
  const now = nowIso ? Date.parse(nowIso) : Date.now();

  const upcoming: FollowUpItem[] = [];
  const past: FollowUpItem[] = [];

  for (const item of items) {
    const starts = startsAtMs(item);
    const isPastByTime = !Number.isNaN(starts) && starts < now;

    if (isTerminalFollowUpStatus(item.status) || isPastByTime) {
      past.push(item);
    } else {
      upcoming.push(item);
    }
  }

  upcoming.sort(byStartsAtAsc);
  past.sort(byStartsAtDesc);

  return { upcoming, past };
}

export function followUpPageInfo(total: number, page: number, pageSize: number): FollowUpPageInfo {
  const safePageSize = Math.max(1, pageSize);
  const totalPages = total <= 0 ? 1 : Math.max(1, Math.ceil(total / safePageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);

  const start = total <= 0 ? 0 : (safePage - 1) * safePageSize + 1;
  const end = Math.min(total, safePage * safePageSize);

  return {
    totalPages,
    canPrev: safePage > 1,
    canNext: safePage < totalPages,
    start,
    end,
  };
}
export type FollowUpViewerRole = 'PATIENT' | 'DOCTOR';

export function followUpCounterpartName(item: FollowUpItem, viewerRole: FollowUpViewerRole): string {
  if (viewerRole === 'DOCTOR') {
    return item.patientName || 'Patient';
  }
  return item.doctorName || 'Doctor';
}

export function followUpCounterpartLabel(viewerRole: FollowUpViewerRole): string {
  return viewerRole === 'DOCTOR' ? 'Patient' : 'Doctor';
}
