import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Button, EmptyState } from '../components/ui';
import { LifecycleBar } from '../components/LifecycleBar';
import { AssessmentForm } from '../components/AssessmentForm';
import { PrescribeForm } from '../components/PrescribeForm';
import { CaseImages } from '../components/CaseImages';
import { fetchCase, listPrescriptions } from '../lib/doctor-api';
import type { LifecycleResult } from '../lib/doctor-api';
import { canAssess, canPrescribe, concernLabel, formatAnswers, statusLabel } from '../lib/doctor-format';
import { formatIstDateTime } from '../lib/booking-format';
import { relativeTime } from '../lib/inbox-format';

type Tab = 'overview' | 'assess' | 'prescribe' | 'history';

export default function CasePanel() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const appointmentId = params.get('a');

  const [tab, setTab] = useState<Tab>('overview');

  const caseQuery = useQuery({
    queryKey: ['case', appointmentId],
    queryFn: ({ signal }) => fetchCase(appointmentId ?? '', signal),
    enabled: !!appointmentId,
    staleTime: 30_000,
  });

  const rxQuery = useQuery({
    queryKey: ['rx-list', appointmentId],
    queryFn: ({ signal }) => listPrescriptions(appointmentId ?? '', signal),
    enabled: !!appointmentId && tab === 'history',
    staleTime: 60_000,
  });

  const data = caseQuery.data;
  const status = data?.appointment.status ?? '';

  const onTransitioned = (_res: LifecycleResult) => {
    caseQuery.refetch();
  };

  const consultationId = data?.consultation?.id;

  if (!appointmentId) {
    return (
      <div className="card">
        <EmptyState emoji="🩺" title="No case selected" note="Open a case from your inbox notification (New booking)." action={<Button onClick={() => navigate('/inbox')}>Go to inbox</Button>} />
      </div>
    );
  }

  if (caseQuery.isPending) return (<div className="px-skel-grid"><div className="px-skel px-skel-title" /><div className="px-skel px-skel-card" /><div className="px-skel px-skel-card" /></div>);
  if (caseQuery.isError) {
    return (
      <div className="card">
        <EmptyState emoji="⚠️" title="Couldn't load this case" note={caseQuery.error instanceof Error ? caseQuery.error.message : 'It may not belong to you.'} action={<Button variant="soft" onClick={() => caseQuery.refetch()}>Retry</Button>} />
      </div>
    );
  }
  if (!data) return null;

  return (
    <div className="case-wrap">
      <div className="card case-header">
        <div className="case-header-top">
          <button className="link back" onClick={() => navigate('/inbox')}>← Inbox</button>
          <span className={`status-pill sp-${status.toLowerCase()}`}>{statusLabel(status)}</span>
        </div>
        <h1>{data.patient?.name ?? 'Patient'} — {data.appointment.type}</h1>
        <p className="muted">
          Ref {data.appointment.code} • {formatIstDateTime(data.appointment.startsAt)} IST
          {' '}• {relativeTime(data.appointment.startsAt)}
        </p>
        <LifecycleBar appointmentId={appointmentId} status={status} onTransitioned={onTransitioned} />
      </div>

      <div className="card">
        <div className="seg seg-wide" role="tablist" aria-label="Case sections">
          {(['overview', 'assess', 'prescribe', 'history'] as const).map((t) => (
            <button
              key={t}
              className={`seg-btn ${tab === t ? 'active' : ''}`}
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              disabled={(t === 'assess' && !canAssess(status)) || (t === 'prescribe' && !canPrescribe(status))}
            >
              {t === 'overview' ? 'Overview' : t === 'assess' ? 'Assessment' : t === 'prescribe' ? 'Prescribe' : 'History'}
            </button>
          ))}
        </div>

        {tab === 'overview' && (
          <div className="case-overview">
            {data.patient && (
              <div className="case-patient">
                <h3>Patient</h3>
                <div className="profile-grid">
                  <InfoCell label="Name" value={data.patient.name} />
                  <InfoCell label="DOB" value={data.patient.dob} />
                  <InfoCell label="Gender" value={data.patient.gender} />
                  <InfoCell label="Phone" value={data.patient.phone} />
                  <InfoCell label="Allergies" value={data.patient.allergies.length ? data.patient.allergies.join(', ') : 'None'} />
                  <InfoCell label="Medications" value={data.patient.medications.length ? data.patient.medications.join(', ') : 'None'} />
                  <InfoCell label="Skin history" value={data.patient.dermatologicalHistory ?? 'None'} />
                  <InfoCell label="Medical history" value={data.patient.medicalHistory ?? 'None'} />
                </div>
              </div>
            )}

            {data.assessment && (
              <div className="case-assessment">
                <h3>Intake Assessment</h3>
                <p className="muted">
                  Concerns: {data.assessment.concerns.map(concernLabel).join(', ')}
                  {data.assessment.otherConcern ? ` (${data.assessment.otherConcern})` : ''}
                  {' '}• v{data.assessment.questionnaireVersion} • {data.assessment.status}
                </p>
                {data.assessment.redFlags.length > 0 && (
                  <div className="case-flags">
                    {data.assessment.redFlags.map((f) => (
                      <span key={f} className="status-pill sp-flagged">⚑ {f.replace(/_/g, ' ')}</span>
                    ))}
                  </div>
                )}
                {formatAnswers(data.assessment.answers) && (
                  <p className="case-answers">{formatAnswers(data.assessment.answers)}</p>
                )}
              </div>
            )}

            <CaseImages images={data.images} />

            {data.consultation && (
              <div className="case-clinical">
                <h3>Your Clinical Notes</h3>
                {data.consultation.diagnosis && <p><strong>Dx:</strong> {data.consultation.diagnosis} (severity {data.consultation.severity}/10)</p>}
                {data.consultation.assessmentText && <p>{data.consultation.assessmentText}</p>}
                {data.consultation.treatmentRecommendation && <p><strong>Tx:</strong> {data.consultation.treatmentRecommendation}</p>}
                {data.consultation.advice && <p><strong>Advice:</strong> {data.consultation.advice}</p>}
                {data.consultation.recommendInPerson && (
                  <p className="case-inperson">🏥 In-person recommended: {data.consultation.inPersonReason ?? '—'}</p>
                )}
              </div>
            )}

            {consultationId && (
              <Button variant="soft" onClick={() => navigate(`/chat?c=${encodeURIComponent(consultationId)}`)}>
                💬 Open chat with patient
              </Button>
            )}
          </div>
        )}

        {tab === 'assess' && canAssess(status) && (
          <AssessmentForm
            appointmentId={appointmentId}
            consultation={data.consultation}
            onSaved={() => caseQuery.refetch()}
          />
        )}
        {tab === 'assess' && !canAssess(status) && (
          <EmptyState emoji="🔒" title="Not yet" note="Accept the booking first to record your assessment." />
        )}

        {tab === 'prescribe' && canPrescribe(status) && (
          <PrescribeForm appointmentId={appointmentId} onCreated={() => { caseQuery.refetch(); setTab('history'); }} />
        )}
        {tab === 'prescribe' && !canPrescribe(status) && (
          <EmptyState emoji="💊" title="Start the consultation first" note="Prescriptions can only be issued once the consultation is in progress or completed." />
        )}

        {tab === 'history' && (
          <div className="case-history">
            <h3>Prior Consultations</h3>
            {data.priorConsultations.length === 0 && <p className="muted">No prior completed consultations for this patient.</p>}
            {data.priorConsultations.map((p) => (
              <div key={p.id} className="care-row">
                <div className="care-row-main">
                  <p className="cr-title">{p.doctorName}</p>
                  <p className="muted cr-sub">{p.specialization} • {p.type} • {formatIstDateTime(p.startsAt)}</p>
                </div>
                <div className="care-row-side">
                  {p.paymentStatus && <span className="status-pill">{p.paymentStatus}</span>}
                </div>
              </div>
            ))}

            <h3 style={{ marginTop: 20 }}>Prescriptions Issued</h3>
            {rxQuery.isPending && <div className="skeleton" style={{ height: 60 }} />}
            {(rxQuery.data?.items.length ?? 0) === 0 && !rxQuery.isPending && (
              <p className="muted">No prescriptions yet for this consultation.</p>
            )}
            {rxQuery.data?.items.map((rx) => (
              <div key={rx.id} className="care-row">
                <div className="care-row-main">
                  <p className="cr-title">{rx.medicines.map((m) => m.name).join(', ')}</p>
                  <p className="muted cr-sub">{formatIstDateTime(rx.date)} • {rx.medicines.length} medicine{rx.medicines.length > 1 ? 's' : ''}</p>
                </div>
                <div className="care-row-side">
                  <Button variant="soft" onClick={() => navigate(`/rx?p=${encodeURIComponent(rx.id)}`)}>View</Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function InfoCell({ label, value }: { label: string; value: string }) {
  return (
    <div className="info-cell">
      <span className="ic-label">{label}</span>
      <span className="ic-value">{value}</span>
    </div>
  );
}
