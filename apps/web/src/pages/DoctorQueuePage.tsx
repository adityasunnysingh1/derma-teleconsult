import { useCallback, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, EmptyState } from '../components/ui';
import { LifecycleBar } from '../components/LifecycleBar';
import { fetchDoctorQueue } from '../lib/doctor-queue-api';
import type { DoctorQueueItem, DoctorQueueScope } from '../lib/doctor-queue-api';
import type { LifecycleResult } from '../lib/doctor-api';
import {
  doctorQueueActionLabel,
  doctorQueueCaseHref,
  groupDoctorQueue,
  summarizeDoctorQueue,
} from '../lib/doctor-queue-format';
import type { DoctorQueueSummary } from '../lib/doctor-queue-format';
import { formatIstDateTime } from '../lib/booking-format';
import { relativeTime } from '../lib/inbox-format';

const SCOPES: { value: DoctorQueueScope; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'active', label: 'Active' },
  { value: 'today', label: 'Today' },
  { value: 'upcoming', label: 'Upcoming' },
];

const EMPTY_ITEMS: DoctorQueueItem[] = [];

function QueueCard({
  item,
  onTransitioned,
}: {
  item: DoctorQueueItem;
  onTransitioned: (res: LifecycleResult) => void;
}) {
  const href = doctorQueueCaseHref(item);
  const name = item.patientName || item.patientPhone || 'Patient';
  const statusClass = `status-pill sp-${item.status.toLowerCase()}`;

  return (
    <article className="card">
      <div className="case-header-top">
        <div>
          <strong>{name}</strong>
          <p className="muted">
            {`${formatIstDateTime(item.startsAt)} IST \u00b7 ${relativeTime(item.startsAt)} \u00b7 ${item.consultationType}`}
          </p>
        </div>
        <Link className="btn btn-primary" to={href}>
          {doctorQueueActionLabel(item.action)}
        </Link>
      </div>

      <div className="case-flags">
        <span className={statusClass}>{item.status}</span>
        {item.isActive ? <span className="status-pill">Active</span> : null}
        {item.isToday ? <span className="status-pill">Today</span> : null}
        <span className="status-pill">{item.intakeSubmitted ? 'Intake ready' : 'Intake pending'}</span>
        <span className="status-pill">{item.imageCount} images</span>
        <span className="status-pill">{item.messageCount} messages</span>
        {item.appointmentCode ? <span className="status-pill">{item.appointmentCode}</span> : null}
      </div>

      <LifecycleBar appointmentId={item.appointmentId} status={item.status} onTransitioned={onTransitioned} />

      {item.consultationId ? (
        <p className="muted">
          <Link to={`/chat?c=${encodeURIComponent(item.consultationId)}`}>Open chat with patient</Link>
        </p>
      ) : null}

      {item.lastMessageAt ? (
        <p className="muted">{`Last message: ${formatIstDateTime(item.lastMessageAt)} IST`}</p>
      ) : null}
    </article>
  );
}

function Section({
  title,
  items,
  onTransitioned,
}: {
  title: string;
  items: DoctorQueueItem[];
  onTransitioned: (res: LifecycleResult) => void;
}) {
  if (items.length === 0) return null;

  return (
    <section aria-label={title}>
      <h3>{title}</h3>
      {items.map((it) => (
        <QueueCard key={it.appointmentId} item={it} onTransitioned={onTransitioned} />
      ))}
    </section>
  );
}

function Glance({ summary }: { summary: DoctorQueueSummary }) {
  return (
    <div className="card">
      <h3>Today at a glance</h3>
      <div className="case-flags">
        <span className="status-pill">Active {summary.active}</span>
        <span className="status-pill">Needs acceptance {summary.needsAcceptance}</span>
        <span className="status-pill">Needs scheduling {summary.needsScheduling}</span>
        <span className="status-pill">Ready to start {summary.readyToStart}</span>
        <span className="status-pill">Today {summary.today}</span>
        <span className="status-pill">Upcoming {summary.upcoming}</span>
        <span className="status-pill">Open total {summary.openTotal}</span>
      </div>
    </div>
  );
}

export default function DoctorQueuePage() {
  const [scope, setScope] = useState<DoctorQueueScope>('all');
  const queryClient = useQueryClient();

  const listQuery = useQuery({
    queryKey: ['doctor-queue', 'list', scope],
    queryFn: ({ signal }) => fetchDoctorQueue(scope, 50, signal),
    staleTime: 15_000,
    refetchInterval: 30_000,
  });

  const summaryQuery = useQuery({
    queryKey: ['doctor-queue', 'summary'],
    queryFn: ({ signal }) => fetchDoctorQueue('all', 100, signal),
    staleTime: 30_000,
    refetchInterval: 30_000,
  });

  const data = listQuery.data;
  const items = data ? data.items : EMPTY_ITEMS;
  const groups = useMemo(() => groupDoctorQueue(items, data?.now), [items, data?.now]);

  const summary = useMemo(() => {
    const sd = summaryQuery.data;
    return sd ? summarizeDoctorQueue(sd.items, sd.now) : null;
  }, [summaryQuery.data]);

  const handleTransitioned = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ['doctor-queue'] });
  }, [queryClient]);

  return (
    <div className="case-wrap">
      <div className="card">
        <p className="px-eyebrow">Active cases and scheduling</p>
        <h1>Doctor Queue</h1>
        <div className="seg seg-wide" role="tablist" aria-label="Queue scope">
          {SCOPES.map((s) => (
            <button
              key={s.value}
              type="button"
              className={`seg-btn ${scope === s.value ? 'active' : ''}`}
              role="tab"
              aria-selected={scope === s.value}
              onClick={() => setScope(s.value)}
            >
              {s.label}
            </button>
          ))}
        </div>
        <p className="muted">
          {data ? `Showing ${data.items.length} of ${data.total} open appointments. Scope: ${data.scope}.` : 'Loading queue...'}
        </p>
        <Button onClick={() => void listQuery.refetch()}>Refresh</Button>
      </div>

      {summary ? <Glance summary={summary} /> : null}

      {listQuery.isPending ? <div className="px-skel-grid"><div className="px-skel px-skel-card" /><div className="px-skel px-skel-card" /><div className="px-skel px-skel-card" /></div> : null}

      {listQuery.isError ? (
        <div className="card">
          <EmptyState
            emoji={"\u26a0\ufe0f"}
            title="Couldn't load your queue"
            note={listQuery.error instanceof Error ? listQuery.error.message : 'Please try again.'}
            action={<Button variant="soft" onClick={() => void listQuery.refetch()}>Retry</Button>}
          />
        </div>
      ) : null}

      {data ? (
        <>
          <Section title="Active" items={groups.active} onTransitioned={handleTransitioned} />
          <Section title="Today" items={groups.today} onTransitioned={handleTransitioned} />
          <Section title="Upcoming" items={groups.upcoming} onTransitioned={handleTransitioned} />
          {groups.active.length === 0 && groups.today.length === 0 && groups.upcoming.length === 0 ? (
            <div className="card">
              <EmptyState emoji={"\ud83d\udcc5"} title="No open cases" note="New bookings will appear here." />
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}