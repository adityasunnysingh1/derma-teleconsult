import { useCallback, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ConsultationModeValue } from '@derma/contracts';
import { ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useToast } from '../components/Toast';
import { Button, EmptyState } from '../components/ui';
import { SlotPicker } from '../components/SlotPicker';
import { HoldCountdown } from '../components/HoldCountdown';
import {
  createPaymentOrder, fetchCatalog, holdSlot, paymentStatus, releaseHold,
} from '../lib/booking-api';
import type { CatalogDoctor, SlotItem } from '../lib/booking-api';
import {
  formatIstDateTime, formatMoney, HOLD_TTL_MS, mapHoldError, mapOrderError, pickBookableMode,
} from '../lib/booking-format';
import { loadRazorpay, razorpayKey } from '../lib/razorpay';

type Step = 'idle' | 'held' | 'ordering' | 'paying' | 'pending' | 'success' | 'failed' | 'expired';

function errCode(e: unknown): string | undefined {
  return e instanceof ApiError ? e.code : undefined;
}
function errMsg(e: unknown, fallback: string): string {
  return e instanceof ApiError ? e.message : fallback;
}

export default function BookingPage() {
  const { user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const queryClient = useQueryClient();

  const doctorId = params.get('doctor') ?? '';
  const stateDoctor = (location.state as { doctor?: CatalogDoctor } | null)?.doctor;

  const catalogQuery = useQuery({
    queryKey: ['catalog'],
    queryFn: ({ signal }) => fetchCatalog(undefined, signal),
    enabled: !stateDoctor && !!doctorId,
    staleTime: 60_000,
  });
  const doctor: CatalogDoctor | undefined =
    stateDoctor ?? catalogQuery.data?.items.find((d) => d.id === doctorId);

  const mode: ConsultationModeValue = useMemo(() => {
    const q = params.get('mode');
    if (q === 'CHAT' || q === 'VIDEO' || q === 'FOLLOW_UP') return q;
    return doctor ? pickBookableMode(doctor.fees) : 'CHAT';
  }, [params, doctor]);

  const fee = doctor?.fees.find((f) => f.mode === mode);

  const [step, setStep] = useState<Step>('idle');
  const [slot, setSlot] = useState<SlotItem | null>(null);
  const [apptId, setApptId] = useState<string | null>(null);
  const [expiresAtMs, setExpiresAtMs] = useState<number>(0);
  const [orderId, setOrderId] = useState<string | null>(null);
  const [orderCode, setOrderCode] = useState<string | undefined>();
  const [failMsg, setFailMsg] = useState<string>('');
  const holdingRef = useRef(false);
  const key = razorpayKey();

  const statusQuery = useQuery({
    queryKey: ['payment', orderId],
    queryFn: ({ signal }) => paymentStatus(orderId ?? '', signal),
    enabled: !!orderId && (step === 'paying' || step === 'pending'),
    refetchInterval: 2500,
    refetchIntervalInBackground: false,
  });

  const onExpire = useCallback(() => {
    setStep((s) => (s === 'held' || s === 'pending' || s === 'paying' ? 'expired' : s));
  }, []);

  const holdMut = useMutation({
    mutationFn: (s: SlotItem) => holdSlot({ doctorId, startsAt: s.startsAt, consultationType: mode }),
    onMutate: () => { holdingRef.current = true; },
    onSuccess: (res) => {
      setApptId(res.id);
      const exp = res.holdExpiresAt ? Date.parse(res.holdExpiresAt) : NaN;
      setExpiresAtMs(Number.isNaN(exp) ? Date.now() + HOLD_TTL_MS : exp);
      setStep('held');
      toast.push('success', 'Slot held for 10 minutes. Complete payment to confirm.');
    },
    onError: (e) => {
      setFailMsg(mapHoldError(errCode(e)));
      toast.push('error', mapHoldError(errCode(e)));
    },
    onSettled: () => { holdingRef.current = false; },
  });

  const orderMut = useMutation({
    mutationFn: () => createPaymentOrder(apptId ?? '', {}),
    onSuccess: async (res) => {
      setOrderId(res.id);
      setOrderCode(res.appointmentCode);
      if (!key) { setStep('pending'); return; }
      setStep('paying');
      try {
        const Rz = await loadRazorpay();
        const rz = new Rz({
          key,
          amount: res.amountPaise,
          currency: res.currency || 'INR',
          name: 'Derma Teleconsult',
          description: doctor ? `Consultation with ${doctor.name}` : 'Consultation',
          order_id: res.providerOrderId,
          prefill: { name: user?.name ?? undefined, contact: user?.phone ?? undefined, email: user?.email ?? undefined },
          theme: { color: '#0d9488' },
          handler: { success: () => { /* trust polled status */ } },
          modal: { ondismiss: () => setStep('pending') },
        });
        rz.on('payment.failed', (r) => {
          setFailMsg(r.error?.description ?? 'Payment failed. Your slot is still held — retry.');
          setStep('failed');
          toast.push('error', 'Payment failed.');
        });
        rz.open();
      } catch {
        setStep('pending');
        toast.push('info', 'Checkout unavailable; order created. We will confirm when the gateway captures it.');
      }
    },
    onError: (e) => {
      setFailMsg(mapOrderError(errCode(e)));
      toast.push('error', mapOrderError(errCode(e)));
      setStep((s) => (s === 'ordering' ? 'held' : s));
    },
  });

  const releaseMut = useMutation({
    mutationFn: () => releaseHold(apptId ?? ''),
    onSuccess: () => {
      toast.push('info', 'Hold released.');
      reset();
    },
    onError: (e) => toast.push('error', errMsg(e, 'Could not release the hold.')),
  });

  const reset = () => {
    setStep('idle'); setSlot(null); setApptId(null); setOrderId(null);
    setOrderCode(undefined); setFailMsg(''); setExpiresAtMs(0);
  };

  // promote to success when the polled status flips
  const polled = statusQuery.data?.status;
  const promoted = useRef(false);
  if ((step === 'paying' || step === 'pending') && polled === 'SUCCESSFUL' && !promoted.current) {
    promoted.current = true;
    setStep('success');
    queryClient.invalidateQueries({ queryKey: ['inbox'] });
    queryClient.invalidateQueries({ queryKey: ['unread'] });
    toast.push('success', 'Payment confirmed — your consultation is booked!');
  }
  if ((step === 'paying' || step === 'pending') && polled === 'FAILED' && !promoted.current) {
    promoted.current = true;
    setFailMsg('Payment failed. Your slot is still held — you can retry.');
    setStep('failed');
  }

  if (user?.role && user.role !== 'PATIENT') {
    return (
      <div className="card">
        <EmptyState emoji="🔒" title="Patients only" note="Booking consultations is a patient action. Sign in with a patient account to continue." />
      </div>
    );
  }
  if (!doctorId) {
    return (
      <div className="card">
        <EmptyState emoji="🧭" title="No doctor selected" note="Pick a dermatologist from the Discover page first." action={<Button onClick={() => navigate('/')}>Browse doctors</Button>} />
      </div>
    );
  }

  const stepper = (
    <div className="stepper" aria-hidden="true">
      {(['idle', 'held', 'paying', 'success'] as const).map((s, i) => {
        const order = { idle: 0, held: 1, ordering: 1, paying: 2, pending: 2, success: 3, failed: 2, expired: 0 }[s];
        const cur = { idle: 0, held: 1, ordering: 1, paying: 2, pending: 2, success: 3, failed: 2, expired: 0 }[step];
        return <span key={s} className={`step-dot ${order <= cur ? 'on' : ''}`} data-i={i} />;
      })}
    </div>
  );

  return (
    <div className="booking-wrap">
      <div className="card booking-head">
        <p className="px-eyebrow">Secure booking</p>
        <button className="link back" onClick={() => (step === 'idle' ? navigate('/') : undefined)} disabled={step !== 'idle'}>← Back to doctors</button>
        <h1>{doctor ? `Book with ${doctor.name}` : 'Book consultation'}</h1>
        <p className="muted">
          {doctor ? `${doctor.specialization} • ${doctor.experienceYears}+ yrs` : 'Loading doctor…'}
          {fee ? ` • ${mode} ${formatMoney(fee.amountPaise)}` : ''}
        </p>
        {stepper}
      </div>

      {step === 'idle' && (
        <div className="card">
          <h2>Choose a time</h2>
          <p className="muted">Slots are shown in IST. Holding reserves it for 10 minutes.</p>
          <SlotPicker doctorId={doctorId} disabled={holdMut.isPending} onSelect={(s) => { setSlot(s); holdMut.mutate(s); }} />
          {holdMut.isPending && <p className="hint">Reserving your slot…</p>}
        </div>
      )}

      {(step === 'held' || step === 'ordering') && slot && (
        <div className="card hold-card">
          <p className="px-eyebrow">Confirm and pay</p>
          <HoldCountdown expiresAtMs={expiresAtMs} onExpire={onExpire} />
          <div className="hold-summary">
            <p className="hold-when">{formatIstDateTime(slot.startsAt)} IST</p>
            <p className="hold-mode">{mode} consultation{doctor ? ` with ${doctor.name}` : ''}</p>
            <p className="hold-price">{fee ? formatMoney(fee.amountPaise) : 'Priced by doctor'}</p>
          </div>
          <div className="hold-actions">
            <Button loading={orderMut.isPending} onClick={() => { setStep('ordering'); orderMut.mutate(); }}>
              {key ? 'Pay securely' : 'Create order'}
            </Button>
            <Button variant="ghost" loading={releaseMut.isPending} onClick={() => releaseMut.mutate()}>Release</Button>
          </div>
        </div>
      )}

      {step === 'pending' && (
        <div className="card pending-card">
          <h2>Awaiting secure capture</h2>
          <p className="muted">
            Order created and priced server-side ({orderCode ? `ref ${orderCode}` : 'no code'}).
            {key ? ' Waiting for the gateway to confirm…' : ' No payment gateway is configured in this environment, so capture happens server-side via the signed webhook. Set VITE_RAZORPAY_KEY_ID (+ Razorpay test keys) to complete the flow in the browser.'}
          </p>
          {statusQuery.isFetching && <p className="hint">Checking payment status…</p>}
          <div className="hold-actions">
            <Button variant="soft" onClick={() => statusQuery.refetch()}>Refresh status</Button>
            <Button variant="ghost" loading={releaseMut.isPending} onClick={() => releaseMut.mutate()}>Release hold</Button>
          </div>
        </div>
      )}

      {step === 'failed' && (
        <div className="card failed-card">
          <span className="empty-emoji" aria-hidden="true">⚠️</span>
          <h2>Payment problem</h2>
          <p className="error">{failMsg}</p>
          <div className="hold-actions">
            <Button onClick={() => { setStep('held'); }}>Try again</Button>
            <Button variant="ghost" loading={releaseMut.isPending} onClick={() => releaseMut.mutate()}>Release & pick another</Button>
          </div>
        </div>
      )}

      {step === 'expired' && (
        <div className="card expired-card">
          <span className="empty-emoji" aria-hidden="true">⏳</span>
          <h2>Your hold expired</h2>
          <p className="muted">The 10-minute window closed before payment. No charge was made.</p>
          <Button onClick={reset}>Pick a new slot</Button>
        </div>
      )}

      {step === 'success' && slot && (
        <div className="card success-card">
          <div className="success-check" aria-hidden="true">✓</div>
          <h2>You're booked!</h2>
          <p className="muted">{formatIstDateTime(slot.startsAt)} IST • {mode}{doctor ? ` with ${doctor.name}` : ''}</p>
          {orderCode && <p className="booking-code">Booking ref: <strong>{orderCode}</strong></p>}
          <div className="hold-actions">
            <Button onClick={() => navigate('/inbox')}>See it in your inbox</Button>
            <Button variant="ghost" onClick={() => navigate('/')}>Find another doctor</Button>
          </div>
        </div>
      )}
    </div>
  );
}
