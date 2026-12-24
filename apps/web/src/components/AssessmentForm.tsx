import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useToast } from './Toast';
import { Button } from './ui';
import { recordAssessment } from '../lib/doctor-api';
import type { CaseConsultation } from '../lib/doctor-api';
import { ApiError } from '../lib/api';

interface Props {
  appointmentId: string;
  consultation: CaseConsultation | null;
  onSaved: () => void;
}

export function AssessmentForm({ appointmentId, consultation, onSaved }: Props) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [diagnosis, setDiagnosis] = useState(consultation?.diagnosis ?? '');
  const [severity, setSeverity] = useState(consultation?.severity ?? 5);
  const [assessmentText, setAssessmentText] = useState(consultation?.assessmentText ?? '');
  const [treatment, setTreatment] = useState(consultation?.treatmentRecommendation ?? '');
  const [advice, setAdvice] = useState(consultation?.advice ?? '');
  const [recommendInPerson, setRecommendInPerson] = useState(consultation?.recommendInPerson ?? false);
  const [inPersonReason, setInPersonReason] = useState(consultation?.inPersonReason ?? '');

  const mut = useMutation({
    mutationFn: () => recordAssessment(appointmentId, {
      diagnosis: diagnosis.trim() || undefined,
      severity: severity || undefined,
      assessmentText: assessmentText.trim() || undefined,
      treatmentRecommendation: treatment.trim() || undefined,
      advice: advice.trim() || undefined,
      recommendInPerson,
      inPersonReason: recommendInPerson ? (inPersonReason.trim() || undefined) : undefined,
    }),
    onSuccess: () => {
      toast.push('success', 'Clinical assessment saved.');
      queryClient.invalidateQueries({ queryKey: ['case', appointmentId] });
      onSaved();
    },
    onError: (e) => toast.push('error', e instanceof ApiError ? e.message : 'Could not save assessment.'),
  });

  return (
    <div className="assess-form">
      <h3>Clinical Assessment</h3>
      <div className="grid-2">
        <label className="field">
          <span>Diagnosis</span>
          <input className="input" value={diagnosis} onChange={(e) => setDiagnosis(e.target.value)} placeholder="e.g. Moderate acne vulgaris" />
        </label>
        <label className="field">
          <span>Severity (1-10)</span>
          <div className="q-number">
            <input className="input" type="range" min={1} max={10} value={severity} onChange={(e) => setSeverity(Number(e.target.value))} />
            <span className="q-number-val">{severity} / 10</span>
          </div>
        </label>
      </div>
      <label className="field">
        <span>Assessment notes</span>
        <textarea className="input" rows={3} value={assessmentText} onChange={(e) => setAssessmentText(e.target.value)} placeholder="Visual findings, differential considerations…" />
      </label>
      <label className="field">
        <span>Treatment recommendation</span>
        <textarea className="input" rows={2} value={treatment} onChange={(e) => setTreatment(e.target.value)} placeholder="Topical regimen, lifestyle, follow-up plan…" />
      </label>
      <label className="field">
        <span>Patient advice</span>
        <input className="input" value={advice} onChange={(e) => setAdvice(e.target.value)} placeholder="Sun protection, moisturiser, avoid picking…" />
      </label>
      <label className="field field-row">
        <span>Recommend in-person visit?</span>
        <button
          type="button"
          className={`switch ${recommendInPerson ? 'on' : ''}`}
          role="switch"
          aria-checked={recommendInPerson}
          onClick={() => setRecommendInPerson((v) => !v)}
        >
          <span className="switch-knob" />
          <span className="switch-text">{recommendInPerson ? 'Yes' : 'No'}</span>
        </button>
      </label>
      {recommendInPerson && (
        <label className="field">
          <span>Reason for in-person referral</span>
          <input className="input" value={inPersonReason} onChange={(e) => setInPersonReason(e.target.value)} placeholder="e.g. Possible scarring, biopsy needed" />
        </label>
      )}
      <Button loading={mut.isPending} onClick={() => mut.mutate()}>Save assessment</Button>
    </div>
  );
}
