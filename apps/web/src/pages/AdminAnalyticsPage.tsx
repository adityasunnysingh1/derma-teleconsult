import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button, EmptyState } from '../components/ui';
import { fetchAdminOverview, fetchAdminTrend, fetchAdminTopDoctors } from '../lib/admin-api';
import type { TopDoctorsSort } from '../lib/admin-api';
import { bucketLabel, countOf, metricLabel, rupeesLabel, sumTrend } from '../lib/admin-analytics-format';

const DAYS_OPTIONS = [7, 30, 90, 366];
const SORTS: TopDoctorsSort[] = ['consultations', 'rating', 'revenue'];

export default function AdminAnalyticsPage() {
  const [days, setDays] = useState(30);
  const [bucket, setBucket] = useState<'day' | 'week'>('day');
  const [sortBy, setSortBy] = useState<TopDoctorsSort>('consultations');

  const overviewQ = useQuery({ queryKey: ['admin-overview', days], queryFn: ({ signal }) => fetchAdminOverview(days, signal), staleTime: 30_000 });
  const trendQ = useQuery({ queryKey: ['admin-trend', days, bucket], queryFn: ({ signal }) => fetchAdminTrend({ days, bucket }, signal), staleTime: 30_000 });
  const topQ = useQuery({ queryKey: ['admin-top', days, sortBy], queryFn: ({ signal }) => fetchAdminTopDoctors({ days, limit: 10, sortBy }, signal), staleTime: 30_000 });

  const ov = overviewQ.data;
  const trend = trendQ.data;
  const top = topQ.data;
  const totals = trend ? sumTrend(trend.points) : null;

  return (
    <div className="case-wrap">
      <div className="card">
        <p className="px-eyebrow">Numbers only, no clinical content</p>
        <h1>Analytics</h1>
        <div className="case-flags">
          <select className="input" value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Window days">
            {DAYS_OPTIONS.map((d) => <option key={d} value={d}>{d} days</option>)}
          </select>
          <Button onClick={() => { void overviewQ.refetch(); void trendQ.refetch(); void topQ.refetch(); }}>Refresh</Button>
        </div>
      </div>

      {overviewQ.isPending ? <div className="skeleton" style={{ height: 160 }} /> : null}
      {overviewQ.isError ? (
        <div className="card"><EmptyState emoji={'\u26a0\ufe0f'} title="Couldn't load overview" note={overviewQ.error instanceof Error ? overviewQ.error.message : 'Retry.'} action={<Button variant="soft" onClick={() => void overviewQ.refetch()}>Retry</Button>} /></div>
      ) : null}
      {ov ? (
        <div className="card">
          <h3>Overview ({ov.window.days} days)</h3>
          <div className="case-flags">
            <span className="status-pill">Users {ov.totals.users.total}</span>
            <span className="status-pill">Approved+accepting {ov.totals.doctors.approvedAndAccepting}</span>
            <span className="status-pill">Appointments {ov.totals.appointments.total}</span>
            <span className="status-pill">Completed consults {ov.totals.consultations.completed}</span>
            <span className="status-pill">Reviews {ov.totals.reviews.count}</span>
            <span className="status-pill">Rating {ov.totals.reviews.ratingAvg ?? 'n/a'}</span>
          </div>
          <div className="case-flags">
            <span className="status-pill">Created {ov.window.appointmentsCreated}</span>
            <span className="status-pill">Completed {ov.window.consultationsCompleted}</span>
            <span className="status-pill">Net revenue {rupeesLabel(ov.window.revenue.netPaise)}</span>
            <span className="status-pill">Captured payments {ov.window.revenue.capturedPayments}</span>
            <span className="status-pill">Successful pays {countOf(ov.window.paymentsByStatus, 'SUCCESSFUL')}</span>
            <span className="status-pill">Refund flags {ov.totals.payments.requiresRefund}</span>
          </div>
        </div>
      ) : null}

      <div className="card">
        <h3>Trend</h3>
        <div className="seg seg-wide" role="tablist" aria-label="Trend bucket">
          {(['day', 'week'] as const).map((b) => (
            <button key={b} type="button" role="tab" aria-selected={bucket === b} className={`seg-btn ${bucket === b ? 'active' : ''}`} onClick={() => setBucket(b)}>{b}</button>
          ))}
        </div>
        {trendQ.isPending ? <div className="skeleton" style={{ height: 160 }} /> : null}
        {trend ? (
          <>
            {trend.points.map((p) => (
              <div key={p.bucket} className="case-header-top">
                <span className="muted">{bucketLabel(p.bucket)}</span>
                <span className="muted">appts {p.appointmentsCreated} · consults {p.consultationsCompleted} · {rupeesLabel(p.revenueNetPaise)}</span>
              </div>
            ))}
            {totals ? (
              <p className="muted">Total: appts {totals.appointmentsCreated} · consults {totals.consultationsCompleted} · {rupeesLabel(totals.revenueNetPaise)}</p>
            ) : null}
          </>
        ) : null}
      </div>

      <div className="card">
        <h3>Top doctors</h3>
        <div className="seg seg-wide" role="tablist" aria-label="Leaderboard metric">
          {SORTS.map((s) => (
            <button key={s} type="button" role="tab" aria-selected={sortBy === s} className={`seg-btn ${sortBy === s ? 'active' : ''}`} onClick={() => setSortBy(s)}>{metricLabel(s)}</button>
          ))}
        </div>
        {topQ.isPending ? <div className="skeleton" style={{ height: 160 }} /> : null}
        {top ? (
          <>
            {top.items.map((it) => (
              <div key={it.doctorId} className="case-header-top">
                <strong>{it.name}</strong>
                <span className="muted">{it.specialization} · {metricLabel(sortBy)}: {sortBy === 'revenue' ? rupeesLabel(it.value) : it.value} · consults {it.consultationsCompleted} · rating {it.ratingAvg ?? 'n/a'}</span>
              </div>
            ))}
            {top.items.length === 0 ? <p className="muted">No doctors in window.</p> : null}
          </>
        ) : null}
      </div>
    </div>
  );
}