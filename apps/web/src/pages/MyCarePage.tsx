import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { patientProfileUpdateSchema } from '@derma/contracts';
import { useToast } from '../components/Toast';
import { Button, EmptyState } from '../components/ui';
import { StatCard } from '../components/premium';
import {
  fetchHistory, fetchMyFollowUps, fetchPatient, listAssessments, updatePatient,
} from '../lib/care-api';
import type { HistoryItem, PatientDto } from '../lib/care-api';
import { relativeTime } from '../lib/inbox-format';
import { formatIstDateTime } from '../lib/booking-format';

type Tab = 'upcoming' | 'past' | 'assessments';

const EMPTY_PROFILE: PatientDto = {
  id: '', name: '', dob: '', gender: '', preferredLanguage: 'en', phone: '', email: null,
  photoKey: null, allergies: [], medications: [], dermatologicalHistory: null, medicalHistory: null,
  updatedAt: '',
};

function splitList(csv: string): string[] {
  const out: string[] = [];
  for (const part of csv.split(',')) {
    const t = part.trim();
    if (t) out.push(t);
  }
  return out;
}

function InfoCell({ label, value }: { label: string; value: string }) {
  return (
    <div className="info-cell">
      <span className="ic-label">{label}</span>
      <span className="ic-value">{value}</span>
    </div>
  );
}

function ProfileCard({ profile }: { profile: PatientDto }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState(profile);
  const [allergiesText, setAllergiesText] = useState(profile.allergies.join(', '));
  const [medsText, setMedsText] = useState(profile.medications.join(', '));

  const startEdit = () => {
    setForm(profile);
    setAllergiesText(profile.allergies.join(', '));
    setMedsText(profile.medications.join(', '));
    setEditing(true);
  };

  const save = useMutation({
    mutationFn: async () => {
      const patch: Record<string, unknown> = {};
      if (form.name.trim() !== profile.name) patch.name = form.name.trim();
      if (form.dob !== profile.dob) patch.dob = form.dob;
      if (form.gender !== profile.gender) patch.gender = form.gender;
      if (form.preferredLanguage !== profile.preferredLanguage) patch.preferredLanguage = form.preferredLanguage;
      if ((form.email ?? '') !== (profile.email ?? '')) patch.email = form.email?.trim() || null;
      if (allergiesText !== profile.allergies.join(', ')) patch.allergies = splitList(allergiesText);
      if (medsText !== profile.medications.join(', ')) patch.medications = splitList(medsText);
      if ((form.dermatologicalHistory ?? '') !== (profile.dermatologicalHistory ?? '')) patch.dermatologicalHistory = form.dermatologicalHistory || null;
      if ((form.medicalHistory ?? '') !== (profile.medicalHistory ?? '')) patch.medicalHistory = form.medicalHistory || null;
      const parsed = patientProfileUpdateSchema.safeParse(patch);
      if (!parsed.success) {
        throw new Error(parsed.error.issues[0]?.message ?? 'Check the highlighted fields.');
      }
      if (Object.keys(patch).length === 0) throw new Error('Nothing changed to save.');
      return updatePatient(parsed.data);
    },
    onSuccess: (next) => {
      queryClient.setQueryData(['patient'], next);
      setEditing(false);
      toast.push('success', 'Profile updated.');
    },
    onError: (e) => toast.push('error', e instanceof Error ? e.message : 'Could not save profile.'),
  });

  const textField = (label: string, key: 'name' | 'dob' | 'email', type: 'text' | 'date' | 'email') => (
    <label className="field">
      <span>{label}</span>
      <input
        className="input"
        type={type}
        value={String(form[key] ?? '')}
        onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
      />
    </label>
  );

  const areaField = (label: string, key: 'dermatologicalHistory' | 'medicalHistory') => (
    <label className="field">
      <span>{label}</span>
      <textarea
        className="input"
        rows={2}
        value={String(form[key] ?? '')}
        onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
      />
    </label>
  );

  return (
    <div className="card profile-card">
      <div className="profile-top">
        <span className="avatar avatar-lg" aria-hidden="true">{(profile.name || profile.phone || '?').charAt(0).toUpperCase()}</span>
        <div className="profile-id">
          <h2>{profile.name || '—'}</h2>
          <p className="muted">{profile.phone}{profile.email ? ` • ${profile.email}` : ''}</p>
        </div>
        {!editing ? (
          <Button variant="soft" onClick={startEdit}>Edit</Button>
        ) : (
          <div className="row-gap">
            <Button variant="ghost" onClick={() => setEditing(false)} disabled={save.isPending}>Cancel</Button>
            <Button loading={save.isPending} onClick={() => save.mutate()}>Save</Button>
          </div>
        )}
      </div>

      {!editing ? (
        <div className="profile-grid">
          <InfoCell label="Date of birth" value={profile.dob || '—'} />
          <InfoCell label="Gender" value={profile.gender || '—'} />
          <InfoCell label="Language" value={profile.preferredLanguage === 'hi' ? 'Hindi' : 'English'} />
          <InfoCell label="Allergies" value={profile.allergies.length ? profile.allergies.join(', ') : 'None recorded'} />
          <InfoCell label="Medications" value={profile.medications.length ? profile.medications.join(', ') : 'None recorded'} />
          <InfoCell label="Skin history" value={profile.dermatologicalHistory || 'None recorded'} />
          <InfoCell label="Medical history" value={profile.medicalHistory || 'None recorded'} />
        </div>
      ) : (
        <div className="profile-edit">
          <div className="grid-2">
            {textField('Full name', 'name', 'text')}
            {textField('Date of birth', 'dob', 'date')}
          </div>
          <div className="grid-2">
            <label className="field">
              <span>Gender</span>
              <select className="input" value={form.gender} onChange={(e) => setForm((f) => ({ ...f, gender: e.target.value }))}>
                <option value="MALE">Male</option>
                <option value="FEMALE">Female</option>
                <option value="OTHER">Other</option>
              </select>
            </label>
            <label className="field">
              <span>Preferred language</span>
              <select className="input" value={form.preferredLanguage} onChange={(e) => setForm((f) => ({ ...f, preferredLanguage: e.target.value }))}>
                <option value="en">English</option>
                <option value="hi">Hindi</option>
              </select>
            </label>
          </div>
          {textField('Email', 'email', 'email')}
          <div className="grid-2">
            <label className="field">
              <span>Allergies (comma separated)</span>
              <input className="input" value={allergiesText} onChange={(e) => setAllergiesText(e.target.value)} placeholder="e.g. Penicillin, Dust" />
            </label>
            <label className="field">
              <span>Medications (comma separated)</span>
              <input className="input" value={medsText} onChange={(e) => setMedsText(e.target.value)} placeholder="e.g. Thyroxine" />
            </label>
          </div>
          {areaField('Dermatological history', 'dermatologicalHistory')}
          {areaField('Medical history', 'medicalHistory')}
        </div>
      )}
    </div>
  );
}

function HistoryRow({ item }: { item: HistoryItem }) {
  const navigate = useNavigate();
  const reviewable = item.status === 'COMPLETED';
  return (
    <div className="care-row">
      <div className="care-row-main">
        <p className="cr-title">{item.doctorName}</p>
        <p className="muted cr-sub">{item.specialization} • {item.type} • {formatIstDateTime(item.startsAt)}</p>
        {item.diagnosis && <p className="cr-diag"> Dx: {item.diagnosis}</p>}
      </div>
      <div className="care-row-side">
        <span className={`status-pill sp-${item.status.toLowerCase()}`}>{item.status}</span>
        {item.prescriptionCount > 0 && <span className="mini-tag">📝 {item.prescriptionCount} Rx</span>}
        {reviewable && (
          <Button variant="soft" onClick={() => navigate(`/rate?c=${encodeURIComponent(item.consultationId)}`)}>
            Rate visit
          </Button>
        )}
      </div>
    </div>
  );
}

export default function MyCarePage() {
  const navigate = useNavigate();
  const [tab, setTab] = useState<Tab>('upcoming');

  const patientQuery = useQuery({ queryKey: ['patient'], queryFn: fetchPatient, staleTime: 120_000 });
  const followUpsQuery = useQuery({ queryKey: ['follow-ups'], queryFn: () => fetchMyFollowUps(1, 20), staleTime: 60_000 });
  const historyQuery = useQuery({ queryKey: ['history'], queryFn: () => fetchHistory(1, 20), staleTime: 60_000 });
  const assessmentsQuery = useQuery({ queryKey: ['assessments'], queryFn: () => listAssessments(1, 20), staleTime: 60_000 });

  const profile = patientQuery.data ?? EMPTY_PROFILE;
  const activeFollowUps = (followUpsQuery.data?.items ?? []).filter((f) => ['HELD', 'BOOKED', 'ACCEPTED', 'SCHEDULED', 'IN_PROGRESS'].includes(f.status));

  return (
    <div className="mycare-wrap">
      <div className="mycare-hero card">
        <div>
          <h1>My Care</h1>
          <p className="muted">Your profile, visits, assessments and prescriptions — all in one place.</p>
        </div>
        <Button onClick={() => navigate('/intake')}>✨ New skin assessment</Button>
      </div>

      <div className="px-stats">
        <StatCard label="Upcoming" value={activeFollowUps.length} tone="accent" hint="follow-ups and booked visits" />
        <StatCard label="Past visits" value={historyQuery.data?.total ?? 0} hint="completed consultations" />
        <StatCard label="Assessments" value={assessmentsQuery.data?.total ?? 0} hint="skin questionnaires" />
      </div>
      {patientQuery.isPending && <div className="skeleton" style={{ height: 140 }} />}
      {patientQuery.isError && (
        <div className="card">
          <EmptyState emoji="⚠️" title="Couldn’t load your profile" note="It may still be syncing. Try again." action={<Button variant="soft" onClick={() => patientQuery.refetch()}>Retry</Button>} />
        </div>
      )}
      {patientQuery.data && <ProfileCard profile={profile} />}

      <div className="card">
        <div className="seg seg-wide" role="tablist" aria-label="Care sections">
          <button className={`seg-btn ${tab === 'upcoming' ? 'active' : ''}`} role="tab" aria-selected={tab === 'upcoming'} onClick={() => setTab('upcoming')}>
            Upcoming {activeFollowUps.length > 0 && <span className="seg-count">{activeFollowUps.length}</span>}
          </button>
          <button className={`seg-btn ${tab === 'past' ? 'active' : ''}`} role="tab" aria-selected={tab === 'past'} onClick={() => setTab('past')}>
            Past visits
          </button>
          <button className={`seg-btn ${tab === 'assessments' ? 'active' : ''}`} role="tab" aria-selected={tab === 'assessments'} onClick={() => setTab('assessments')}>
            Assessments
          </button>
        </div>

        {tab === 'upcoming' && (
          <div className="care-list">
            {followUpsQuery.isPending && <div className="skeleton" style={{ height: 80 }} />}
            {activeFollowUps.length === 0 && !followUpsQuery.isPending && (
              <EmptyState emoji="🗓️" title="Nothing upcoming" note="Booked consultations will appear here. Tip: your inbox also links straight into live chats and prescriptions." />
            )}
            {activeFollowUps.map((f) => (
              <div key={f.id} className="care-row">
                <div className="care-row-main">
                  <p className="cr-title">Follow-up with {f.doctorName}</p>
                  <p className="muted cr-sub">{f.specialization} • {formatIstDateTime(f.startsAt)}</p>
                </div>
                <div className="care-row-side">
                  <span className="status-pill sp-booked">{f.status}</span>
                  <span className="muted cr-ago">{relativeTime(f.startsAt)}</span>
                </div>
              </div>
            ))}
          </div>
        )}

        {tab === 'past' && (
          <div className="care-list">
            {historyQuery.isPending && <div className="skeleton" style={{ height: 80 }} />}
            {(historyQuery.data?.items.length ?? 0) === 0 && !historyQuery.isPending && (
              <EmptyState emoji="📖" title="No past visits yet" note="Complete your first consultation and it will be archived here." />
            )}
            {historyQuery.data?.items.map((h) => <HistoryRow key={h.consultationId} item={h} />)}
          </div>
        )}

        {tab === 'assessments' && (
          <div className="care-list">
            {assessmentsQuery.isPending && <div className="skeleton" style={{ height: 80 }} />}
            {(assessmentsQuery.data?.items.length ?? 0) === 0 && !assessmentsQuery.isPending && (
              <EmptyState emoji="🧪" title="No assessments yet" note="Run a quick skin assessment so your dermatologist walks in prepared." action={<Button onClick={() => navigate('/intake')}>Start assessment</Button>} />
            )}
            {assessmentsQuery.data?.items.map((a) => (
              <div key={a.id} className="care-row">
                <div className="care-row-main">
                  <p className="cr-title">{a.concerns.map((c) => c.replace(/_/g, ' ').toLowerCase()).join(', ')}</p>
                  <p className="muted cr-sub">{relativeTime(a.createdAt)} • v{a.questionnaireVersion}</p>
                </div>
                <div className="care-row-side">
                  {a.redFlags.length > 0 && <span className="status-pill sp-flagged">⚑ {a.redFlags.length} flag{a.redFlags.length > 1 ? 's' : ''}</span>}
                  <span className={`status-pill sp-${a.status.toLowerCase()}`}>{a.status}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
