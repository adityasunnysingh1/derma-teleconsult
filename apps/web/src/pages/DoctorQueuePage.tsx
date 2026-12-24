import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Button, EmptyState } from '../components/ui';
import { fetchDoctorQueue } from '../lib/doctor-queue-api';
import type { DoctorQueueItem, DoctorQueueScope } from '../lib/doctor-queue-api';
import {
  doctorQueueActionLabel,
  doctorQueueCaseHref,
  groupDoctorQueue,
} from '../lib/doctor-queue-format';
import { formatIstDateTime } from '../lib/booking-format';
import { relativeTime } from '../lib/inbox-format';

const SCOPES: { value: DoctorQueueScope; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'active', label: 'Active' },
  { value: 'today', label: 'Today' },
  { value: 'upcoming', label: 'Upcoming' },
];

const EMPTY_ITEMS: DoctorQueueItem[] = [];

function QueueCard({ item }: { item: DoctorQueueItem }) {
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

      {item.lastMessageAt ? (
        <p className="muted">{`Last message: ${formatIstDateTime(item.lastMessageAt)} IST`}</p>
      ) : null}
    </article>
  );
}

function Section({ title, items }: { title: string; items: DoctorQueueItem[] }) {
  if (items.length === 0) return null;
  return (
    <section aria-label={title}>
      <h3>{title}</h3>
      {items.map((it) => (
        <QueueCard key={it.appointmentId} item={it} />
      ))}
    </section>
  );
}

export default function DoctorQueuePage() {
  const [scope, setScope] = useState<DoctorQueueScope>('all');

  const queueQuery = useQuery({
    queryKey: ['doctor-queue', scope],
    queryFn: ({ signal }) => fetchDoctorQueue(scope, 50, signal),
    staleTime: 15_000,
  });

  const data = queueQuery.data;
  const items = data ? data.items : EMPTY_ITEMS;
  const groups = useMemo(() => groupDoctorQueue(items, data?.now), [items, data?.now]);

  return (
    <div className="case-wrap">
      <div className="card">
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
        <Button onClick={() => void queueQuery.refetch()}>Refresh</Button>
      </div>

      {queueQuery.isPending ? <div className="skeleton" style={{ height: 240 }} /> : null}

      {queueQuery.isError ? (
        <div className="card">
          <EmptyState
            emoji="\u26a0\ufe0f"
            title="Couldn't load your queue"
            note={queueQuery.error instanceof Error ? queueQuery.error.message : 'Please try again.'}
            action={<Button variant="soft" onClick={() => void queueQuery.refetch()}>Retry</Button>}
          />
        </div>
      ) : null}

      {data ? (
        <>
          <Section title="Active" items={groups.active} />
          <Section title="Today" items={groups.today} />
          <Section title="Upcoming" items={groups.upcoming} />
          {groups.active.length === 0 && groups.today.length === 0 && groups.upcoming.length === 0 ? (
            <div className="card">
              <EmptyState emoji="\ud83d\udcc5" title="No open cases" note="New bookings will appear here." />
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
