import type { DoctorQueueItem, DoctorQueueScope } from './doctor-queue-api';

export interface DoctorQueueGroups {
  active: DoctorQueueItem[];
  today: DoctorQueueItem[];
  upcoming: DoctorQueueItem[];
}

export interface DoctorQueueSummary {
  active: number;
  needsAcceptance: number;
  needsScheduling: number;
  readyToStart: number;
  today: number;
  upcoming: number;
  openTotal: number;
}

export function doctorQueueActionLabel(action: DoctorQueueItem['action']): string {
  switch (action) {
    case 'OPEN_CASE':
      return 'Open case';
    case 'ACCEPT_CASE':
      return 'Accept case';
    case 'SCHEDULE_CASE':
      return 'Schedule case';
    case 'START_CONSULTATION':
      return 'Start consultation';
    case 'VIEW_SCHEDULE':
      return 'View schedule';
    default:
      return 'Open';
  }
}

export function doctorQueueCaseHref(item: DoctorQueueItem): string {
  return `/case?a=${encodeURIComponent(item.appointmentId)}`;
}

function byStartsAt(a: DoctorQueueItem, b: DoctorQueueItem): number {
  const at = Date.parse(a.startsAt);
  const bt = Date.parse(b.startsAt);
  if (at !== bt) return at - bt;
  return a.appointmentId.localeCompare(b.appointmentId);
}

export function groupDoctorQueue(items: DoctorQueueItem[], nowIso?: string): DoctorQueueGroups {
  const now = nowIso ? Date.parse(nowIso) : Date.now();
  const active: DoctorQueueItem[] = [];
  const today: DoctorQueueItem[] = [];
  const upcoming: DoctorQueueItem[] = [];

  for (const item of items) {
    if (item.isActive || item.status === 'IN_PROGRESS') { active.push(item); continue; }
    if (item.isToday) { today.push(item); continue; }
    const starts = Date.parse(item.startsAt);
    if (!Number.isNaN(starts) && starts >= now) upcoming.push(item);
  }

  active.sort(byStartsAt);
  today.sort(byStartsAt);
  upcoming.sort(byStartsAt);
  return { active, today, upcoming };
}

export function filterDoctorQueueByScope(items: DoctorQueueItem[], scope: DoctorQueueScope): DoctorQueueItem[] {
  if (scope === 'all') return items;
  if (scope === 'active') return items.filter((i) => i.isActive || i.status === 'IN_PROGRESS');
  if (scope === 'today') return items.filter((i) => i.isToday);
  return items.filter((i) => !i.isToday && Date.parse(i.startsAt) >= Date.now());
}

export function summarizeDoctorQueue(items: DoctorQueueItem[], nowIso?: string): DoctorQueueSummary {
  const now = nowIso ? Date.parse(nowIso) : Date.now();
  let active = 0, today = 0, upcoming = 0, needsAcceptance = 0, needsScheduling = 0, readyToStart = 0;

  for (const item of items) {
    if (item.isActive || item.status === 'IN_PROGRESS') { active += 1; }
    else if (item.isToday) { today += 1; }
    else { const starts = Date.parse(item.startsAt); if (!Number.isNaN(starts) && starts >= now) upcoming += 1; }

    switch (item.action) {
      case 'ACCEPT_CASE': needsAcceptance += 1; break;
      case 'SCHEDULE_CASE': needsScheduling += 1; break;
      case 'START_CONSULTATION': readyToStart += 1; break;
      default: break;
    }
  }

  return { active, needsAcceptance, needsScheduling, readyToStart, today, upcoming, openTotal: items.length };
}