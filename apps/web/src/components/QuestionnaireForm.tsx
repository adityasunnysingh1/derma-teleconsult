import type { AnswerValue } from '../lib/intake';
import type { Question } from '../lib/care-api';
import { questionControl } from '../lib/intake';

interface Props {
  questions: Question[];
  answers: Record<string, AnswerValue>;
  issues: Record<string, string[] | undefined>;
  coerce: (key: string, raw: unknown) => AnswerValue;
  onChange: (key: string, value: AnswerValue) => void;
}

export function QuestionnaireForm({ questions, answers, issues, coerce, onChange }: Props) {
  return (
    <div className="questionnaire">
      {questions.map((q, i) => {
        const control = questionControl(q);
        const val = answers[q.key];
        const err = issues[q.key]?.[0];
        return (
          <div key={q.key} className={`q-block ${err ? 'q-error' : ''}`}>
            <p className="q-label">
              <span className="q-num">{i + 1}</span>
              {q.label}
              {q.required === false && <span className="q-optional">optional</span>}
            </p>
            {q.help && <p className="q-help muted">{q.help}</p>}

            {control === 'choice' && (
              <div className="q-choices">
                {(q.options ?? []).map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    className={`chip ${val === opt ? 'active' : ''}`}
                    onClick={() => onChange(q.key, coerce(q.key, opt))}
                  >
                    {opt}
                  </button>
                ))}
              </div>
            )}

            {control === 'multi' && (
              <div className="q-choices">
                {(q.options ?? []).map((opt) => {
                  const arr = Array.isArray(val) ? val : [];
                  const on = arr.includes(opt);
                  return (
                    <button
                      key={opt}
                      type="button"
                      className={`chip ${on ? 'active' : ''}`}
                      onClick={() => onChange(q.key, coerce(q.key, on ? arr.filter((x) => x !== opt) : [...arr, opt]))}
                    >
                      {opt}
                    </button>
                  );
                })}
              </div>
            )}

            {control === 'toggle' && (
              <button
                type="button"
                className={`switch ${val === true ? 'on' : ''}`}
                role="switch"
                aria-checked={val === true}
                onClick={() => onChange(q.key, coerce(q.key, val !== true))}
              >
                <span className="switch-knob" />
                <span className="switch-text">{val === true ? 'Yes' : 'No'}</span>
              </button>
            )}

            {control === 'number' && (
              <div className="q-number">
                <input
                  className="input"
                  type="range"
                  min={q.min ?? 0}
                  max={q.max ?? 10}
                  value={typeof val === 'number' ? val : 0}
                  onChange={(e) => onChange(q.key, coerce(q.key, Number(e.target.value)))}
                />
                <span className="q-number-val">{typeof val === 'number' ? val : 0}{q.max === 10 ? ' / 10' : ''}</span>
              </div>
            )}

            {control === 'text' && (
              <input
                className="input"
                value={typeof val === 'string' ? val : ''}
                onChange={(e) => onChange(q.key, coerce(q.key, e.target.value))}
                placeholder="Type your answer…"
              />
            )}

            {err && <p className="error">{err}</p>}
          </div>
        );
      })}
    </div>
  );
}
