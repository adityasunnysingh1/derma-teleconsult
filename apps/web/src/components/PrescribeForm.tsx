import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useToast } from './Toast';
import { Button } from './ui';
import { createPrescription } from '../lib/doctor-api';
import { ApiError } from '../lib/api';

interface MedicineRow {
  name: string; dosage: string; frequency: string; duration: string; instructions: string;
}

const EMPTY_ROW: MedicineRow = { name: '', dosage: '', frequency: '', duration: '', instructions: '' };

interface Props {
  appointmentId: string;
  onCreated: () => void;
}

export function PrescribeForm({ appointmentId, onCreated }: Props) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [rows, setRows] = useState<MedicineRow[]>([{ ...EMPTY_ROW }]);
  const [instructions, setInstructions] = useState('');
  const [followUpNote, setFollowUpNote] = useState('');
  const [followUpAt, setFollowUpAt] = useState('');

  const updateRow = (i: number, key: keyof MedicineRow, val: string) => {
    setRows((prev) => prev.map((r, idx) => (idx === i ? { ...r, [key]: val } : r)));
  };
  const addRow = () => setRows((prev) => [...prev, { ...EMPTY_ROW }]);
  const removeRow = (i: number) => setRows((prev) => prev.filter((_, idx) => idx !== i));

  const valid = rows.some((r) => r.name.trim() && r.dosage.trim() && r.frequency.trim());

  const mut = useMutation({
    mutationFn: () => createPrescription(appointmentId, {
      medicines: rows
        .filter((r) => r.name.trim() && r.dosage.trim() && r.frequency.trim())
        .map((r) => ({
          name: r.name.trim(),
          dosage: r.dosage.trim(),
          frequency: r.frequency.trim(),
          duration: r.duration.trim() || undefined,
          instructions: r.instructions.trim() || undefined,
        })),
      instructions: instructions.trim() || undefined,
      followUpNote: followUpNote.trim() || undefined,
      followUpAt: followUpAt ? new Date(followUpAt).toISOString() : undefined,
    }),
    onSuccess: () => {
      toast.push('success', 'Prescription issued. Patient notified.');
      queryClient.invalidateQueries({ queryKey: ['case', appointmentId] });
      queryClient.invalidateQueries({ queryKey: ['unread'] });
      onCreated();
    },
    onError: (e) => toast.push('error', e instanceof ApiError ? e.message : 'Could not create prescription.'),
  });

  return (
    <div className="prescribe-form">
      <h3>Prescription</h3>
      <div className="rx-rows">
        {rows.map((r, i) => (
          <div key={i} className="rx-row">
            <input className="input" placeholder="Medicine name" value={r.name} onChange={(e) => updateRow(i, 'name', e.target.value)} />
            <input className="input" placeholder="Dosage" value={r.dosage} onChange={(e) => updateRow(i, 'dosage', e.target.value)} />
            <input className="input" placeholder="Frequency" value={r.frequency} onChange={(e) => updateRow(i, 'frequency', e.target.value)} />
            <input className="input" placeholder="Duration (opt)" value={r.duration} onChange={(e) => updateRow(i, 'duration', e.target.value)} />
            <input className="input" placeholder="Instructions (opt)" value={r.instructions} onChange={(e) => updateRow(i, 'instructions', e.target.value)} />
            {rows.length > 1 && (
              <button className="rx-remove" onClick={() => removeRow(i)} aria-label="Remove row">✕</button>
            )}
          </div>
        ))}
      </div>
      <button className="rx-add" onClick={addRow}>+ Add medicine</button>

      <label className="field">
        <span>General instructions</span>
        <textarea className="input" rows={2} value={instructions} onChange={(e) => setInstructions(e.target.value)} placeholder="Apply to affected areas, avoid sun…" />
      </label>
      <div className="grid-2">
        <label className="field">
          <span>Follow-up note</span>
          <input className="input" value={followUpNote} onChange={(e) => setFollowUpNote(e.target.value)} placeholder="Reassess in 4 weeks" />
        </label>
        <label className="field">
          <span>Follow-up date</span>
          <input className="input" type="date" value={followUpAt} onChange={(e) => setFollowUpAt(e.target.value)} />
        </label>
      </div>

      <Button loading={mut.isPending} disabled={!valid} onClick={() => mut.mutate()}>Issue prescription</Button>
      {!valid && <p className="hint">At least one medicine with name, dosage and frequency is required.</p>}
    </div>
  );
}
