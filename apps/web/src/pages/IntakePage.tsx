import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { answersSchemaFor, buildQuestionnaire } from '@derma/contracts';
import type { SkinConcernValue } from '@derma/contracts';
import { useToast } from '../components/Toast';
import { Button, EmptyState, Spinner } from '../components/ui';
import { QuestionnaireForm } from '../components/QuestionnaireForm';
import { PhotoUploader } from '../components/PhotoUploader';
import { GuidelinesPanel } from '../components/GuidelinesPanel';
import {
  fetchGuidelines, createAssessment, fetchQuestionnaire, listAssessmentImages, submitAssessment, updateAssessment,
} from '../lib/care-api';
import type { AssessmentSubmitResult, ImageDto } from '../lib/care-api';
import { ApiError } from '../lib/api';
import {
  buildAnswersFromSchema, coerceAnswer, CONCERN_OPTIONS, concernLabel,
  getSchemaShape, RED_FLAG_COPY, validateDraft,
} from '../lib/intake';
import type { AnswerValue } from '../lib/intake';

type Step = 'concerns' | 'questions' | 'photos' | 'done';

function stepIndex(s: Step): number {
  return { concerns: 0, questions: 1, photos: 2, done: 3 }[s];
}

export default function IntakePage() {
  const toast = useToast();
  const navigate = useNavigate();

  const [step, setStep] = useState<Step>('concerns');
  const [concerns, setConcerns] = useState<SkinConcernValue[]>([]);
  const [otherConcern, setOtherConcern] = useState('');
  const [answers, setAnswers] = useState<Record<string, AnswerValue>>({});
  const [issues, setIssues] = useState<Record<string, string[] | undefined>>({});
  const [assessmentId, setAssessmentId] = useState<string | null>(null);
  const [images, setImages] = useState<ImageDto[]>([]);
  const [result, setResult] = useState<AssessmentSubmitResult | null>(null);
  const [busy, setBusy] = useState(false);

  const questionnaireQuery = useQuery({
    queryKey: ['questionnaire', concerns],
    queryFn: ({ signal }) => fetchQuestionnaire(concerns, signal),
    enabled: stepIndex(step) >= stepIndex('concerns') && concerns.length > 0,
  });

  const questions = questionnaireQuery.data?.questions;
  const guidelinesQuery = useQuery({ queryKey: ['guidelines'], queryFn: ({ signal }) => fetchGuidelines(signal), staleTime: 600_000 });
  const needsOther = concerns.includes('OTHER');

  // Schema shape for coercion — derived from the SAME contracts the server validates against.
  const schemaShape = useMemo(() => {
    if (concerns.length === 0) return {};
    return getSchemaShape(answersSchemaFor(buildQuestionnaire(concerns)));
  }, [concerns]);

  const coerce = useCallback(
    (key: string, raw: unknown): AnswerValue => coerceAnswer(schemaShape[key], raw),
    [schemaShape],
  );

  // Auto-fill defaults from the schema when questions load.
  useEffect(() => {
    if (!questions || questions.length === 0 || concerns.length === 0) return;
    setAnswers((prev) => {
      if (Object.keys(prev).length > 0) return prev;
      return buildAnswersFromSchema(concerns);
    });
  }, [questions, concerns]);

  const toggleConcern = (c: SkinConcernValue) => {
    setConcerns((prev) => {
      if (prev.includes(c)) return prev.filter((x) => x !== c);
      if (prev.length >= 6) {
        toast.push('info', 'Up to 6 concerns per assessment.');
        return prev;
      }
      return [...prev, c];
    });
    setAnswers({});
    setIssues({});
  };

  const goQuestions = () => {
    if (concerns.length === 0) {
      toast.push('error', 'Pick at least one concern to begin.');
      return;
    }
    setStep('questions');
  };

  const goPhotos = async () => {
    const check = validateDraft(concerns, otherConcern, answers);
    if (!check.ok) {
      setIssues(check.issues ?? {});
      toast.push('error', check.error ?? 'Please complete the questionnaire.');
      return;
    }
    setIssues({});
    setBusy(true);
    try {
      const created = await createAssessment({
        concerns,
        otherConcern: needsOther ? otherConcern.trim() : undefined,
        answers,
      });
      setAssessmentId(created.id);
      const imgs = await listAssessmentImages(created.id);
      setImages(imgs.items);
      setStep('photos');
    } catch (e) {
      toast.push('error', e instanceof ApiError ? e.message : 'Could not start the assessment.');
    } finally {
      setBusy(false);
    }
  };

  const saveAnswers = async () => {
    if (!assessmentId) return;
    const check = validateDraft(concerns, otherConcern, answers);
    if (!check.ok) {
      setIssues(check.issues ?? {});
      toast.push('error', check.error ?? 'Answers need attention.');
      return;
    }
    setBusy(true);
    try {
      await updateAssessment(assessmentId, {
        concerns,
        otherConcern: needsOther ? otherConcern.trim() : undefined,
        answers,
      });
      toast.push('success', 'Answers saved.');
    } catch (e) {
      toast.push('error', e instanceof ApiError ? e.message : 'Could not save.');
    } finally {
      setBusy(false);
    }
  };

  const finish = async () => {
    if (!assessmentId) return;
    setBusy(true);
    try {
      const res = await submitAssessment(assessmentId);
      setResult(res);
      setStep('done');
    } catch (e) {
      if (e instanceof ApiError && e.code === 'ASSESSMENT_LOCKED') {
        toast.push('info', 'This assessment was already submitted.');
        navigate('/me');
        return;
      }
      toast.push('error', e instanceof ApiError ? e.message : 'Could not submit.');
    } finally {
      setBusy(false);
    }
  };

  const urgent = result?.advice === 'URGENT_IN_PERSON_REVIEW';

  return (
    <div className="intake-wrap">
      <div className="card intake-card">
        <div className="intake-steps" aria-hidden="true">
          {(['concerns', 'questions', 'photos', 'done'] as const).map((s) => (
            <span key={s} className={`dot ${stepIndex(step) >= stepIndex(s) ? 'active' : ''}`} />
          ))}
        </div>

        {step === 'concerns' && (
          <div className="stack">
            <h2>What shall we look at today?</h2>
            <p className="muted">Choose up to 6 concerns. We'll tailor the questions to each.</p>
            <div className="concern-grid">
              {CONCERN_OPTIONS.map((c) => {
                const value = c as SkinConcernValue;
                const on = concerns.includes(value);
                return (
                  <button
                    key={c}
                    type="button"
                    className={`concern-tile ${on ? 'on' : ''}`}
                    onClick={() => toggleConcern(value)}
                    aria-pressed={on}
                  >
                    <span className="ct-label">{concernLabel(c)}</span>
                    {on && <span className="ct-check" aria-hidden="true">✓</span>}
                  </button>
                );
              })}
            </div>
            {needsOther && (
              <label className="field">
                <span>Describe your concern</span>
                <input className="input" value={otherConcern} onChange={(e) => setOtherConcern(e.target.value)} placeholder="e.g. persistent patch on calf" />
              </label>
            )}
            <Button onClick={goQuestions} disabled={concerns.length === 0}>Continue →</Button>
          </div>
        )}

        {step === 'questions' && (
          questionnaireQuery.isPending ? (
            <div className="center"><Spinner /></div>
          ) : questionnaireQuery.isError || !questions || questions.length === 0 ? (
            <EmptyState emoji="⚠️" title="Couldn't load questions" note="Try again in a moment." action={<Button variant="soft" onClick={() => questionnaireQuery.refetch()}>Retry</Button>} />
          ) : (
            <div className="stack">
              <h2>Tell us more</h2>
              <p className="muted">{questions.length} quick questions • answers stay private to your care team.</p>
              <QuestionnaireForm
                questions={questions}
                answers={answers}
                issues={issues}
                coerce={coerce}
                onChange={(k, v) => setAnswers((prev) => ({ ...prev, [k]: v }))}
              />
              <div className="row-between">
                <Button variant="ghost" onClick={() => setStep('concerns')}>← Back</Button>
                <Button loading={busy} onClick={() => void goPhotos()}>Add photos →</Button>
              </div>
            </div>
          )
        )}

        {step === 'photos' && (
          <div className="stack">
            <h2>Photos help a lot</h2>
            <GuidelinesPanel data={guidelinesQuery.data} loading={guidelinesQuery.isPending} />
            <p className="muted">Clear, well-lit photos of the area. Front + close-up is usually enough. Optional — you can submit without.</p>
            {assessmentId && (
              <PhotoUploader
                assessmentId={assessmentId}
                images={images}
                onAdded={(img) => setImages((prev) => [...prev.filter((x) => x.id !== img.id), img])}
                onRemoved={(id) => setImages((prev) => prev.filter((x) => x.id !== id))}
              />
            )}
            <div className="row-between">
              <Button variant="ghost" loading={busy} onClick={() => void saveAnswers()}>Save answer edits</Button>
              <Button loading={busy} onClick={() => void finish()}>Submit assessment →</Button>
            </div>
          </div>
        )}

        {step === 'done' && result && (
          <div className="stack intake-result">
            <div className={`triage-banner ${urgent ? 'triage-urgent' : 'triage-ok'}`}>
              <span className="triage-icon" aria-hidden="true">{urgent ? '🚨' : '✅'}</span>
              <div>
                <h2>{urgent ? 'Please seek in-person care soon' : 'Looks good — book your consult'}</h2>
                <p className="muted">
                  {urgent
                    ? 'Your answers flagged something a dermatologist should examine directly. This is guidance, not a diagnosis.'
                    : 'Your assessment is ready. A matched dermatologist will review it before your consultation.'}
                </p>
              </div>
            </div>
            {result.redFlags.length > 0 && (
              <ul className="flag-list">
                {result.redFlags.map((f) => (
                  <li key={f}>{RED_FLAG_COPY[f] ?? f}</li>
                ))}
              </ul>
            )}
            <p className="disclaimer muted">{result.disclaimer}</p>
            <div className="row-between">
              <Button variant="ghost" onClick={() => navigate('/me')}>My Care</Button>
              <Button onClick={() => navigate('/')}>{urgent ? 'Find a doctor anyway' : 'Find my dermatologist →'}</Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
