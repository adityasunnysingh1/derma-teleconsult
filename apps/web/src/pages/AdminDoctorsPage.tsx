import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, EmptyState } from '../components/ui';
import { useToast } from '../components/Toast';
import {
  approveDoctor,
  fetchAdminDoctors,
  reactivateDoctor,
  rejectDoctor,
  reviewDoctor,
  setAdminToken,
  suspendDoctor,
} from '../lib/admin-api';
import type { AdminDoctorDto, VerificationStatus } from '../lib/admin-api';
import {
  adminPageInfo,
  canApproveOrReject,
  canReactivate,
  canReview,
  canSuspend,
  doctorSummary,
  verificationLabel,
} from '../lib/admin-format';

type StatusFilter = VerificationStatus | 'ALL';
const FILTERS: StatusFilter[] = ['ALL', 'PENDING', 'UNDER_REVIEW', 'APPROVED', 'REJECTED'];
const PAGE_SIZE = 20;

type ActionKind = 'review' | 'approve' | 'reject' | 'suspend' | 'reactivate';

export default function AdminDoctorsPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const qc = useQueryClient();
  const [status, setStatus] = useState<StatusFilter>('ALL');
  const [page, setPage] = useState(1);
  const [rejectId, setRejectId] = useState<string | null>(null);
  const [rejectNote, setRejectNote] = useState('');

  const listQ = useQuery({
    queryKey: ['admin-doctors', status, page],
    queryFn: ({ signal }) => fetchAdminDoctors({ status: status === 'ALL' ? undefined : status, page, pageSize: PAGE_SIZE }, signal),
    staleTime: 15_000,
  });

  const act = useMutation({
    mutationFn: (v: { kind: ActionKind; id: string; note?: string }) => {
      switch (v.kind) {
        case 'review': return reviewDoctor(v.id);
        case 'approve': return approveDoctor(v.id);
        case 'reject': return rejectDoctor(v.id, v.note ?? '');
        case 'suspend': return suspendDoctor(v.id);
        case 'reactivate': return reactivateDoctor(v.id);
      }
    },
    onSuccess: (_d, v) => {
      toast.push('success', `Doctor ${v.kind} done.`);
      if (v.kind === 'reject') { setRejectId(null); setRejectNote(''); }
      void qc.invalidateQueries({ queryKey: ['admin-doctors'] });
    },
    onError: (e) => toast.push('error', e instanceof Error ? e.message : 'Action failed.'),
  });

  const items = (listQ.data?.items ?? []) as AdminDoctorDto[];
  const info = adminPageInfo(listQ.data?.total ?? 0, page, PAGE_SIZE);

  const doReject = (id: string) => {
    const note = rejectNote.trim();
    if (note.length < 5 || note.length > 1000) { toast.push('error', 'Rejection note must be 5-1000 chars.'); return; }
    act.mutate({ kind: 'reject', id, note });
  };

  return (
    <div className="case-wrap">
      <div className="card">
        <p className="px-eyebrow">Onboarding and access control</p>
        <h1>Doctor verification</h1>
        <div className="seg seg-wide" role="tablist" aria-label="Filter by verification status">
          {FILTERS.map((f) => (
            <button key={f} type="button" role="tab" aria-selected={status === f}
              className={`seg-btn ${status === f ? 'active' : ''}`}
              onClick={() => { setStatus(f); setPage(1); }}>
              {f === 'ALL' ? 'All' : verificationLabel(f)}
            </button>
          ))}
        </div>
        <p className="muted">
          {listQ.data ? `Showing ${info.start}-${info.end} of ${listQ.data.total}. Page ${page}/${info.totalPages}.` : 'Loading...'}
        </p>
        <div className="case-flags">
          <Button variant="soft" disabled={!info.canPrev} onClick={() => setPage((p) => Math.max(1, p - 1))}>Previous</Button>
          <Button variant="soft" disabled={!info.canNext} onClick={() => setPage((p) => Math.min(info.totalPages, p + 1))}>Next</Button>
          <Button onClick={() => void listQ.refetch()}>Refresh</Button>
          <Button variant="ghost" onClick={() => { setAdminToken(null); navigate('/admin/login'); }}>Sign out</Button>
        </div>
      </div>

      {listQ.isPending ? <div className="skeleton" style={{ height: 200 }} /> : null}
      {listQ.isError ? (
        <div className="card">
          <EmptyState emoji={'\u26a0\ufe0f'} title="Couldn't load doctors" note={listQ.error instanceof Error ? listQ.error.message : 'Retry.'}
            action={<Button variant="soft" onClick={() => void listQ.refetch()}>Retry</Button>} />
        </div>
      ) : null}
      {items.length === 0 && !listQ.isPending ? (
        <div className="card"><EmptyState emoji={'\ud83d\udd0d'} title="No doctors" note="No doctors match this filter." /></div>
      ) : null}

      {items.map((d) => (
        <div key={d.id} className="card">
          <div className="case-header-top">
            <strong>{doctorSummary(d)}</strong>
            <span className="status-pill">{verificationLabel(d.verificationStatus)}</span>
          </div>
          <p className="muted">Account: {d.accountStatus} · Accepting: {d.isAccepting ? 'yes' : 'no'}</p>
          {d.verificationNote ? <p className="muted">Note: {d.verificationNote}</p> : null}
          <div className="case-flags">
            {canReview(d.verificationStatus) && (
              <Button loading={act.isPending} onClick={() => act.mutate({ kind: 'review', id: d.id })}>Start review</Button>
            )}
            {canApproveOrReject(d.verificationStatus) && (
              <>
                <Button loading={act.isPending} onClick={() => act.mutate({ kind: 'approve', id: d.id })}>Approve</Button>
                <Button variant="soft" loading={act.isPending} onClick={() => { setRejectId(d.id); setRejectNote(''); }}>Reject</Button>
              </>
            )}
            {canSuspend(d.accountStatus) && (
              <Button variant="soft" loading={act.isPending} onClick={() => act.mutate({ kind: 'suspend', id: d.id })}>Suspend</Button>
            )}
            {canReactivate(d.accountStatus) && (
              <Button variant="soft" loading={act.isPending} onClick={() => act.mutate({ kind: 'reactivate', id: d.id })}>Reactivate</Button>
            )}
          </div>
          {rejectId === d.id && (
            <div className="case-flags">
              <input className="input" value={rejectNote} onChange={(e) => setRejectNote(e.target.value)} placeholder="Rejection note (5-1000 chars)" aria-label="Rejection note" />
              <Button loading={act.isPending} onClick={() => doReject(d.id)}>Confirm reject</Button>
              <Button variant="ghost" onClick={() => setRejectId(null)}>Cancel</Button>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}