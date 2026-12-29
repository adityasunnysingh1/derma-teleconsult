import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ConsultationModeValue } from '@derma/contracts';
import { Button, EmptyState } from '../components/ui';
import { useToast } from '../components/Toast';
import {
  createRule,
  deleteException,
  deleteRule,
  fetchExceptions,
  fetchFees,
  fetchPracticeStatus,
  fetchRules,
  setAccepting,
  setException,
  setFees,
} from '../lib/practice-api';
import type { AvailabilityExceptionDto, AvailabilityRuleDto, DoctorFeeDto } from '../lib/practice-api';
import {
  dayLabel,
  hhmmToMinute,
  paiseToRupees,
  ruleWindowError,
  rulesOverlap,
  rupeesToPaise,
  summarizeException,
  summarizeRule,
} from '../lib/practice-format';

type Tab = 'hours' | 'exceptions' | 'fees' | 'accepting';
const MODES: ConsultationModeValue[] = ['CHAT', 'VIDEO', 'FOLLOW_UP'];
const TABS: { value: Tab; label: string }[] = [
  { value: 'hours', label: 'Hours' },
  { value: 'exceptions', label: 'Exceptions' },
  { value: 'fees', label: 'Fees' },
  { value: 'accepting', label: 'Accepting' },
];

export default function PracticeSettingsPage() {
  const [tab, setTab] = useState<Tab>('hours');
  const toast = useToast();
  const qc = useQueryClient();

  const rulesQ = useQuery({ queryKey: ['practice-rules'], queryFn: ({ signal }) => fetchRules(signal), staleTime: 30_000 });
  const exQ = useQuery({ queryKey: ['practice-exceptions'], queryFn: ({ signal }) => fetchExceptions(signal), staleTime: 30_000 });
  const feesQ = useQuery({ queryKey: ['practice-fees'], queryFn: ({ signal }) => fetchFees(signal), staleTime: 30_000 });
  const statusQ = useQuery({ queryKey: ['practice-status'], queryFn: ({ signal }) => fetchPracticeStatus(signal), staleTime: 15_000 });

  const [day, setDay] = useState(1);
  const [start, setStart] = useState('09:00');
  const [end, setEnd] = useState('17:00');
  const [slot, setSlot] = useState('30');

  const [exDate, setExDate] = useState('');
  const [exKind, setExKind] = useState<'HOLIDAY' | 'CUSTOM_HOURS'>('HOLIDAY');
  const [exStart, setExStart] = useState('10:00');
  const [exEnd, setExEnd] = useState('14:00');

  const [feeInput, setFeeInput] = useState<Record<ConsultationModeValue, string>>({ CHAT: '', VIDEO: '', FOLLOW_UP: '' });

  useEffect(() => {
    const data = feesQ.data;
    if (!data) return;
    setFeeInput((prev) => {
      const next = { ...prev };
      for (const f of data as DoctorFeeDto[]) next[f.mode] = String(paiseToRupees(f.amountPaise));
      return next;
    });
  }, [feesQ.data]);

  const fail = (e: unknown) => toast.push('error', e instanceof Error ? e.message : 'Request failed.');

  const addRule = useMutation({
    mutationFn: () => {
      const s = hhmmToMinute(start);
      const e = hhmmToMinute(end);
      const sl = Number(slot);
      if (s === null || e === null) throw new Error('Use HH:MM for start and end.');
      const err = ruleWindowError(s, e, sl);
      if (err) throw new Error(err);
      const candidate = { id: 'new', doctorId: 'me', dayOfWeek: day, startMinute: s, endMinute: e, slotMinutes: sl, breaks: [] };
      const existing = (rulesQ.data ?? []) as AvailabilityRuleDto[];
      if (existing.some((r) => rulesOverlap(r, candidate))) throw new Error('Overlaps an existing rule on that day.');
      return createRule({ dayOfWeek: day, startMinute: s, endMinute: e, slotMinutes: sl, breaks: [] });
    },
    onSuccess: () => { toast.push('success', 'Rule added.'); void qc.invalidateQueries({ queryKey: ['practice-rules'] }); },
    onError: fail,
  });

  const delRule = useMutation({
    mutationFn: (id: string) => deleteRule(id),
    onSuccess: () => { toast.push('success', 'Rule removed.'); void qc.invalidateQueries({ queryKey: ['practice-rules'] }); },
    onError: fail,
  });

  const saveEx = useMutation({
    mutationFn: () => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(exDate)) throw new Error('Pick a date (YYYY-MM-DD).');
      if (exKind === 'CUSTOM_HOURS') {
        const s = hhmmToMinute(exStart);
        const e = hhmmToMinute(exEnd);
        if (s === null || e === null || e <= s) throw new Error('Custom hours need a valid start/end window.');
        return setException({ date: exDate, kind: exKind, windows: [{ startMinute: s, endMinute: e }] });
      }
      return setException({ date: exDate, kind: exKind });
    },
    onSuccess: () => { toast.push('success', 'Exception saved.'); void qc.invalidateQueries({ queryKey: ['practice-exceptions'] }); },
    onError: fail,
  });

  const delEx = useMutation({
    mutationFn: (id: string) => deleteException(id),
    onSuccess: () => { toast.push('success', 'Exception removed.'); void qc.invalidateQueries({ queryKey: ['practice-exceptions'] }); },
    onError: fail,
  });

  const saveFees = useMutation({
    mutationFn: () => {
      const fees = MODES
        .map((mode) => ({ mode, raw: feeInput[mode].trim() }))
        .filter((f) => f.raw !== '')
        .map((f) => ({ mode: f.mode, amountPaise: rupeesToPaise(Number(f.raw)) }));
      if (fees.length === 0) throw new Error('Set at least one fee.');
      for (const f of fees) {
        if (!Number.isInteger(f.amountPaise) || f.amountPaise < 0 || f.amountPaise > 10_000_000) {
          throw new Error('Fees must be 0 to 100000 rupees.');
        }
      }
      return setFees({ fees });
    },
    onSuccess: () => { toast.push('success', 'Fees saved.'); void qc.invalidateQueries({ queryKey: ['practice-fees'] }); },
    onError: fail,
  });

  const toggleAccepting = useMutation({
    mutationFn: (accepting: boolean) => setAccepting({ accepting }),
    onSuccess: () => { toast.push('success', 'Accepting updated.'); void qc.invalidateQueries({ queryKey: ['practice-status'] }); },
    onError: fail,
  });

  const rules = (rulesQ.data ?? []) as AvailabilityRuleDto[];
  const exceptions = (exQ.data ?? []) as AvailabilityExceptionDto[];
  const status = statusQ.data;

  return (
    <div className="case-wrap">
      <div className="card">
        <p className="px-eyebrow">Availability, fees and booking control</p>
        <h1>Practice settings</h1>
        <div className="seg seg-wide" role="tablist" aria-label="Practice settings sections">
          {TABS.map((t) => (
            <button
              key={t.value}
              type="button"
              role="tab"
              aria-selected={tab === t.value}
              className={`seg-btn ${tab === t.value ? 'active' : ''}`}
              onClick={() => setTab(t.value)}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'hours' && (
        <div className="card">
          <h3>Weekly hours</h3>
          {rulesQ.isPending ? <div className="skeleton" style={{ height: 120 }} /> : null}
          {rulesQ.isError ? <EmptyState emoji={'\u26a0\ufe0f'} title="Couldn't load hours" note="Retry." action={<Button variant="soft" onClick={() => void rulesQ.refetch()}>Retry</Button>} /> : null}
          {rules.length === 0 && !rulesQ.isPending ? <p className="muted">No rules yet. Add your weekly working window below.</p> : null}
          {rules.map((r) => (
            <div key={r.id} className="case-header-top">
              <span className="muted">{summarizeRule(r)}</span>
              <Button variant="soft" loading={delRule.isPending} onClick={() => delRule.mutate(r.id)}>Remove</Button>
            </div>
          ))}
          <div className="case-flags">
            <select className="input" value={day} onChange={(e) => setDay(Number(e.target.value))} aria-label="Day of week">
              {[0, 1, 2, 3, 4, 5, 6].map((d) => <option key={d} value={d}>{dayLabel(d)}</option>)}
            </select>
            <input className="input" value={start} onChange={(e) => setStart(e.target.value)} placeholder="09:00" aria-label="Start" />
            <input className="input" value={end} onChange={(e) => setEnd(e.target.value)} placeholder="17:00" aria-label="End" />
            <input className="input" value={slot} onChange={(e) => setSlot(e.target.value)} placeholder="30" aria-label="Slot minutes" />
            <Button loading={addRule.isPending} onClick={() => addRule.mutate()}>Add rule</Button>
          </div>
        </div>
      )}

      {tab === 'exceptions' && (
        <div className="card">
          <h3>Holidays / custom hours</h3>
          {exQ.isPending ? <div className="skeleton" style={{ height: 120 }} /> : null}
          {exceptions.length === 0 && !exQ.isPending ? <p className="muted">No exceptions. Defaults apply every week.</p> : null}
          {exceptions.map((x) => (
            <div key={x.id} className="case-header-top">
              <span className="muted">{summarizeException(x)}</span>
              <Button variant="soft" loading={delEx.isPending} onClick={() => delEx.mutate(x.id)}>Remove</Button>
            </div>
          ))}
          <div className="case-flags">
            <input className="input" type="date" value={exDate} onChange={(e) => setExDate(e.target.value)} aria-label="Exception date" />
            <select className="input" value={exKind} onChange={(e) => setExKind(e.target.value as 'HOLIDAY' | 'CUSTOM_HOURS')} aria-label="Exception kind">
              <option value="HOLIDAY">Holiday (closed)</option>
              <option value="CUSTOM_HOURS">Custom hours</option>
            </select>
            {exKind === 'CUSTOM_HOURS' && (
              <>
                <input className="input" value={exStart} onChange={(e) => setExStart(e.target.value)} placeholder="10:00" aria-label="Custom start" />
                <input className="input" value={exEnd} onChange={(e) => setExEnd(e.target.value)} placeholder="14:00" aria-label="Custom end" />
              </>
            )}
            <Button loading={saveEx.isPending} onClick={() => saveEx.mutate()}>Save exception</Button>
          </div>
        </div>
      )}

      {tab === 'fees' && (
        <div className="card">
          <h3>Consultation fees (rupees)</h3>
          {feesQ.isPending ? <div className="skeleton" style={{ height: 120 }} /> : null}
          {MODES.map((m) => (
            <div key={m} className="case-header-top">
              <span className="muted">{m}</span>
              <input
                className="input"
                inputMode="numeric"
                value={feeInput[m]}
                onChange={(e) => setFeeInput((prev) => ({ ...prev, [m]: e.target.value }))}
                placeholder="500"
                aria-label={`${m} fee in rupees`}
              />
            </div>
          ))}
          <Button loading={saveFees.isPending} onClick={() => saveFees.mutate()}>Save fees</Button>
        </div>
      )}

      {tab === 'accepting' && (
        <div className="card">
          <h3>Accepting new bookings</h3>
          {statusQ.isPending ? <div className="skeleton" style={{ height: 80 }} /> : null}
          {status ? (
            <>
              <p className="muted">
                Verification: <span className="status-pill">{status.verificationStatus}</span>
                {' '}Currently: <span className="status-pill">{status.isAccepting ? 'Accepting' : 'Paused'}</span>
              </p>
              {status.verificationStatus !== 'APPROVED' && !status.isAccepting ? (
                <p className="muted">Admin approval is required before you can accept bookings.</p>
              ) : null}
              <Button
                loading={toggleAccepting.isPending}
                disabled={status.verificationStatus !== 'APPROVED' && !status.isAccepting}
                onClick={() => toggleAccepting.mutate(!status.isAccepting)}
              >
                {status.isAccepting ? 'Pause bookings' : 'Start accepting'}
              </Button>
            </>
          ) : null}
        </div>
      )}
    </div>
  );
}