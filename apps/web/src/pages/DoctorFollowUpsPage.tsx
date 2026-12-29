import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button, EmptyState } from '../components/ui';
import { fetchMyFollowUps } from '../lib/care-api';
import type { FollowUpItem } from '../lib/care-api';
import {
  followUpCounterpartLabel,
  followUpCounterpartName,
  followUpPageInfo,
  followUpStatusLabel,
  groupFollowUps,
} from '../lib/follow-up-format';
import { formatIstDateTime } from '../lib/booking-format';
import { relativeTime } from '../lib/inbox-format';

const PAGE_SIZE = 20;
const EMPTY_ITEMS: FollowUpItem[] = [];

function DoctorFollowUpCard({ item }: { item: FollowUpItem }) {
  const statusClass = `status-pill sp-${item.status.toLowerCase()}`;
  const name = followUpCounterpartName(item, 'DOCTOR');

  return (
    <article className="card">
      <div className="case-header-top">
        <div>
          <strong>{name}</strong>
          <p className="muted">
            {`${item.consultationType} \u00b7 ${item.specialization}`}
          </p>
        </div>
        <span className={statusClass}>{followUpStatusLabel(item.status)}</span>
      </div>

      <p className="muted">
        {`Starts: ${formatIstDateTime(item.startsAt)} IST \u00b7 ${relativeTime(item.startsAt)}`}
      </p>

      {item.endsAt ? (
        <p className="muted">{`Ends: ${formatIstDateTime(item.endsAt)} IST`}</p>
      ) : null}

      <div className="case-flags">
        {item.code ? <span className="status-pill">{item.code}</span> : null}
        {item.followUpOfId ? <span className="status-pill">Linked to prior visit</span> : null}
        {item.reminderSentAt ? (
          <span className="status-pill">Reminder sent</span>
        ) : (
          <span className="status-pill">Reminder pending</span>
        )}
      </div>

      {item.reminderSentAt ? (
        <p className="muted">{`Reminder: ${formatIstDateTime(item.reminderSentAt)} IST`}</p>
      ) : null}
    </article>
  );
}

function Section({ title, items }: { title: string; items: FollowUpItem[] }) {
  if (items.length === 0) return null;

  return (
    <section aria-label={title}>
      <h3>{title}</h3>
      {items.map((it) => (
        <DoctorFollowUpCard key={it.id} item={it} />
      ))}
    </section>
  );
}

export default function DoctorFollowUpsPage() {
  const [page, setPage] = useState(1);

  const followUpsQuery = useQuery({
    queryKey: ['doctor-follow-ups', page],
    queryFn: ({ signal }) => fetchMyFollowUps(page, PAGE_SIZE, signal),
    staleTime: 30_000,
    refetchInterval: 60_000,
  });

  const data = followUpsQuery.data;
  const items = data ? data.items : EMPTY_ITEMS;
  const groups = useMemo(() => groupFollowUps(items), [items]);

  const info = useMemo(
    () => followUpPageInfo(data?.total ?? 0, page, PAGE_SIZE),
    [data?.total, page],
  );

  return (
    <div className="case-wrap">
      <div className="card">
        <p className="px-eyebrow">Patients you are following up</p>
        <h1>Follow-up patients</h1>
        <p className="muted">
          {data
            ? `Showing ${info.start}-${info.end} of ${data.total}. Page ${page}/${info.totalPages}.`
            : 'Loading follow-ups...'}
        </p>

        <div className="case-flags">
          <Button
            variant="soft"
            disabled={!info.canPrev}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            Previous
          </Button>
          <Button
            variant="soft"
            disabled={!info.canNext}
            onClick={() => setPage((p) => Math.min(info.totalPages, p + 1))}
          >
            Next
          </Button>
          <Button onClick={() => void followUpsQuery.refetch()}>Refresh</Button>
        </div>
      </div>

      {followUpsQuery.isPending ? <div className="skeleton" style={{ height: 240 }} /> : null}

      {followUpsQuery.isError ? (
        <div className="card">
          <EmptyState
            emoji={'\u26a0\ufe0f'}
            title="Couldn't load follow-ups"
            note={followUpsQuery.error instanceof Error ? followUpsQuery.error.message : 'Please try again.'}
            action={
              <Button variant="soft" onClick={() => void followUpsQuery.refetch()}>
                Retry
              </Button>
            }
          />
        </div>
      ) : null}

      {data ? (
        <>
          <Section title="Upcoming" items={groups.upcoming} />
          <Section title="Past" items={groups.past} />

          {groups.upcoming.length === 0 && groups.past.length === 0 ? (
            <div className="card">
              <EmptyState
                emoji={'\ud83d\udd14'}
                title="No follow-ups yet"
                note={`Follow-ups booked by your ${followUpCounterpartLabel('DOCTOR').toLowerCase()}s will appear here.`}
              />
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}