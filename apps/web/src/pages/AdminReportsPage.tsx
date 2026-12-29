import { useCallback, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { ReportKind, ReportStatus } from '@derma/contracts';
import { EmptyState } from '../components/ui';
import {
  completeReport,
  createReport,
  failReport,
  fetchReport,
  fetchReports,
  startReport,
} from '../lib/admin-reports-api';
import type { CreateReportBody, ReportWire } from '../lib/admin-reports-api';
import { canComplete, canFail, canStart, fmtDate } from '../lib/admin-reports-format';

const KINDS: ReportKind[] = ['ADMIN_ANALYTICS'];
const STATUSES: ReportStatus[] = ['PENDING', 'RUNNING', 'COMPLETED', 'FAILED'];
const PAGE_SIZE = 20;

export default function AdminReportsPage() {
  const [page, setPage] = useState(1);
  const [fStatus, setFStatus] = useState<'' | ReportStatus>('');
  const [fKind, setFKind] = useState<'' | ReportKind>('');
  const [cKind, setCKind] = useState<ReportKind>('ADMIN_ANALYTICS');
  const [cFrom, setCFrom] = useState('');
  const [cTo, setCTo] = useState('');
  const [cParams, setCParams] = useState('');
  const [detail, setDetail] = useState<ReportWire | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const listQ = useQuery({
    queryKey: ['admin-reports', page, fStatus, fKind],
    queryFn: ({ signal }) =>
      fetchReports(
        {
          kind: fKind || undefined,
          status: fStatus || undefined,
          page,
          pageSize: PAGE_SIZE,
        },
        signal,
      ),
    staleTime: 15_000,
  });

  const items = listQ.data?.items ?? [];
  const total = listQ.data?.total ?? items.length;
  const pageCount = useMemo(() => Math.max(1, Math.ceil(total / PAGE_SIZE)), [total]);

  const refresh = useCallback(() => {
    setActionError(null);
    void listQ.refetch();
  }, [listQ]);

  const createM = useMutation({
    mutationFn: (body: CreateReportBody) => createReport(body),
    onSuccess: refresh,
    onError: (e) => setActionError(e instanceof Error ? e.message : 'Create failed.'),
  });
  const startM = useMutation({
    mutationFn: (id: string) => startReport(id),
    onSuccess: refresh,
    onError: (e) => setActionError(e instanceof Error ? e.message : 'Start failed.'),
  });
  const completeM = useMutation({
    mutationFn: (id: string) => completeReport(id, {}),
    onSuccess: refresh,
    onError: (e) => setActionError(e instanceof Error ? e.message : 'Complete failed.'),
  });
  const failM = useMutation({
    mutationFn: (arg: { id: string; error: string }) => failReport(arg.id, { error: arg.error }),
    onSuccess: refresh,
    onError: (e) => setActionError(e instanceof Error ? e.message : 'Fail action failed.'),
  });
  const viewM = useMutation({
    mutationFn: (id: string) => fetchReport(id),
    onSuccess: (r) => setDetail(r),
    onError: (e) => setActionError(e instanceof Error ? e.message : 'Load detail failed.'),
  });

  const submitCreate = useCallback(
    (ev: FormEvent) => {
      ev.preventDefault();
      setActionError(null);
      if (!cFrom || !cTo) {
        setActionError('fromDate and toDate are required.');
        return;
      }
      const from = new Date(cFrom);
      const to = new Date(cTo);
      if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
        setActionError('Invalid date range.');
        return;
      }
      if (from.getTime() > to.getTime()) {
        setActionError('fromDate must be <= toDate.');
        return;
      }
      let params: Record<string, unknown> | undefined;
      const trimmed = cParams.trim();
      if (trimmed) {
        try {
          params = JSON.parse(trimmed) as Record<string, unknown>;
        } catch {
          setActionError('params must be valid JSON.');
          return;
        }
      }
      const body: CreateReportBody = {
        kind: cKind,
        fromDate: from.toISOString(),
        toDate: to.toISOString(),
      };
      if (params) body.params = params;
      createM.mutate(body);
    },
    [cKind, cFrom, cTo, cParams, createM],
  );

  const promptFail = useCallback(
    (id: string) => {
      const msg = window.prompt('Failure reason?');
      if (msg == null) return;
      const error = msg.trim();
      if (!error) {
        setActionError('Failure reason is required.');
        return;
      }
      failM.mutate({ id, error });
    },
    [failM],
  );

  const busy =
    createM.isPending || startM.isPending || completeM.isPending || failM.isPending || viewM.isPending;

  return (
    <div className="case-wrap">
      <div className="card">
        <p className="px-eyebrow">Aggregate report lifecycle</p>
        <h1>Reports</h1>
        <p className="muted">Admin report lifecycle (B19). Aggregates only; no clinical data.</p>
        <form onSubmit={submitCreate} className="case-flags">
          <select className="input" value={cKind} onChange={(e) => setCKind(e.target.value as ReportKind)} aria-label="Report kind">
            {KINDS.map((k) => (
              <option key={k} value={k}>{k}</option>
            ))}
          </select>
          <input className="input" type="date" value={cFrom} onChange={(e) => setCFrom(e.target.value)} aria-label="From date" />
          <input className="input" type="date" value={cTo} onChange={(e) => setCTo(e.target.value)} aria-label="To date" />
          <input className="input" type="text" size={24} value={cParams} onChange={(e) => setCParams(e.target.value)} placeholder="params JSON (optional)" aria-label="Params JSON" />
          <button type="submit" className="btn btn-primary" disabled={createM.isPending}>
            {createM.isPending ? 'Creating...' : 'Create'}
          </button>
        </form>
      </div>

      <div className="card">
        <div className="case-flags">
          <select className="input" value={fStatus} onChange={(e) => { setFStatus(e.target.value as '' | ReportStatus); setPage(1); }} aria-label="Filter status">
            <option value="">(all statuses)</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
          <select className="input" value={fKind} onChange={(e) => { setFKind(e.target.value as '' | ReportKind); setPage(1); }} aria-label="Filter kind">
            <option value="">(all kinds)</option>
            {KINDS.map((k) => (
              <option key={k} value={k}>{k}</option>
            ))}
          </select>
          <input className="input" type="number" min={1} max={pageCount} value={page} onChange={(e) => setPage(Math.max(1, Number(e.target.value) || 1))} style={{ width: 72 }} aria-label="Page" />
          <button type="button" className="btn" disabled={listQ.isFetching} onClick={refresh}>
            {listQ.isFetching ? 'Loading...' : 'Refresh'}
          </button>
          <span className="muted">{total} total</span>
        </div>

        {actionError ? (
          <div className="card">
            <EmptyState emoji={'\u26a0\ufe0f'} title="Action failed" note={actionError} />
          </div>
        ) : null}

        {listQ.isPending ? <div className="skeleton" style={{ height: 160 }} /> : null}
        {listQ.isError ? (
          <div className="card">
            <EmptyState
              emoji={'\u26a0\ufe0f'}
              title="Couldn't load reports"
              note={listQ.error instanceof Error ? listQ.error.message : 'Retry.'}
              action={<button type="button" className="btn" onClick={refresh}>Retry</button>}
            />
          </div>
        ) : null}

        {items.length === 0 && !listQ.isPending && !listQ.isError ? (
          <div className="card">
            <EmptyState emoji={'\ud83d\udcc4'} title="No reports" note="Create one above." />
          </div>
        ) : null}

        {items.map((r) => (
          <div key={r.id} className="card">
            <div className="case-header-top">
              <strong>{r.kind}</strong>
              <span className={`status-pill sp-${r.status.toLowerCase()}`}>{r.status}</span>
              <span className="muted">{r.id.slice(0, 8)}</span>
            </div>
            <div className="case-flags">
              <span className="muted">from {fmtDate(r.fromDate)}</span>
              <span className="muted">to {fmtDate(r.toDate)}</span>
              <span className="muted">rows {r.rowCount == null ? '-' : r.rowCount}</span>
              <span className="muted">file {r.fileKey ?? '-'}</span>
              <span className="muted">created {fmtDate(r.createdAt)}</span>
              <span className="muted">completed {fmtDate(r.completedAt)}</span>
            </div>
            {r.error ? <p className="muted">error: {r.error}</p> : null}
            <div className="case-flags">
              <button type="button" className="btn" disabled={viewM.isPending} onClick={() => viewM.mutate(r.id)}>View</button>
              <button type="button" className="btn" disabled={!canStart(r.status) || busy} onClick={() => startM.mutate(r.id)}>Start</button>
              <button type="button" className="btn" disabled={!canComplete(r.status) || busy} onClick={() => completeM.mutate(r.id)}>Complete</button>
              <button type="button" className="btn" disabled={!canFail(r.status) || busy} onClick={() => promptFail(r.id)}>Fail</button>
            </div>
          </div>
        ))}
      </div>

      {detail ? (
        <div className="card">
          <div className="case-header-top">
            <strong>Detail</strong>
            <span className="muted">{detail.id}</span>
            <button type="button" className="btn" onClick={() => setDetail(null)}>Close</button>
          </div>
          <pre className="muted" style={{ whiteSpace: 'pre-wrap', fontSize: 12 }}>{JSON.stringify(detail, null, 2)}</pre>
        </div>
      ) : null}
    </div>
  );
}
