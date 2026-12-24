import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useToast } from './Toast';
import { Button } from './ui';
import { availableActions } from '../lib/doctor-format';
import type { LifecycleAction } from '../lib/doctor-format';
import { accept, cancelByDoctor, complete, noShow, schedule, start } from '../lib/doctor-api';
import type { LifecycleResult } from '../lib/doctor-api';
import { ApiError } from '../lib/api';

interface Props {
  appointmentId: string;
  status: string;
  onTransitioned: (result: LifecycleResult) => void;
}

function runAction(action: LifecycleAction, appointmentId: string, cancelReason?: string): Promise<LifecycleResult> {
  if (action === 'cancel') {
    return cancelByDoctor(appointmentId, { reason: cancelReason });
  }
  const fns: Record<Exclude<LifecycleAction, 'cancel'>, () => Promise<LifecycleResult>> = {
    accept: () => accept(appointmentId),
    schedule: () => schedule(appointmentId),
    start: () => start(appointmentId),
    complete: () => complete(appointmentId),
    noShow: () => noShow(appointmentId),
  };
  return fns[action]();
}

export function LifecycleBar({ appointmentId, status, onTransitioned }: Props) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState<LifecycleAction | null>(null);
  const [cancelReason, setCancelReason] = useState('');

  const mut = useMutation({
    mutationFn: (action: LifecycleAction) =>
      runAction(action, appointmentId, action === 'cancel' ? (cancelReason.trim() || undefined) : undefined),
    onSuccess: (res) => {
      toast.push('success', `Status → ${res.appointment?.status ?? 'updated'}.`);
      queryClient.invalidateQueries({ queryKey: ['case', appointmentId] });
      queryClient.invalidateQueries({ queryKey: ['unread'] });
      onTransitioned(res);
      setConfirming(null);
      setCancelReason('');
    },
    onError: (e) => {
      toast.push('error', e instanceof ApiError ? e.message : 'Transition failed.');
      setConfirming(null);
    },
  });

  const actions = availableActions(status);
  if (actions.length === 0) return null;

  const handleClick = (action: LifecycleAction, confirm?: string) => {
    if (confirm) {
      setConfirming(action);
      return;
    }
    mut.mutate(action);
  };

  return (
    <div className="lifecycle-bar">
      {confirming === null &&
        actions.map((a) => {
          const destructive = a.action === 'cancel' || a.action === 'noShow';
          return (
            <span key={a.action} className={destructive ? 'danger-zone' : undefined}>
              <Button
                variant={a.variant === 'danger' ? 'soft' : a.variant}
                loading={mut.isPending && mut.variables === a.action}
                onClick={() => handleClick(a.action, a.confirm)}
              >
                {a.label}
              </Button>
            </span>
          );
        })}

      {confirming !== null && (
        <div className="lifecycle-confirm">
          <p className="lc-msg">
            {confirming === 'cancel'
              ? 'Cancel this consultation? The patient will be notified.'
              : availableActions(status).find((a) => a.action === confirming)?.confirm ?? 'Are you sure?'}
          </p>
          {confirming === 'cancel' && (
            <input
              className="input lc-reason"
              placeholder="Reason (optional)"
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
            />
          )}
          <div className="lc-actions">
            <Button variant="ghost" onClick={() => { setConfirming(null); setCancelReason(''); }}>Back</Button>
            <span className="danger-zone">
              <Button
                variant="soft"
                loading={mut.isPending && mut.variables === confirming}
                onClick={() => mut.mutate(confirming)}
              >
                Confirm
              </Button>
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
