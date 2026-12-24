import { answersSchemaFor, buildQuestionnaire, skinConcernSchema } from '@derma/contracts';
import type { SkinConcernValue } from '@derma/contracts';
import type { Question } from './care-api';

export const CONCERN_OPTIONS: readonly string[] = skinConcernSchema.options;

export function concernLabel(value: string): string {
  const words = value.replace(/_/g, ' ').toLowerCase().split(' ');
  return words.map((w) => (w ? w.charAt(0).toUpperCase() + w.slice(1) : w)).join(' ');
}

export type AnswerValue = string | number | boolean | string[];

// --- Rendering classifier (which widget to show; NOT used for value derivation) ---
export function questionControl(q: Question): 'choice' | 'multi' | 'toggle' | 'number' | 'text' {
  if (Array.isArray(q.options) && q.options.length > 0) {
    return q.multiple === true ? 'multi' : 'choice';
  }
  const t = q.type ?? q.kind;
  if (t === 'boolean' || t === 'yesno' || t === 'toggle' || t === 'switch') return 'toggle';
  if (t === 'number' || t === 'scale' || t === 'slider' || t === 'range') return 'number';
  return 'text';
}

// --- Schema-based value derivation (the fix) ---
// Duck-typed zod field inspection: no direct zod import needed.
// _def.typeName is a stable identifier across zod v3.x.
interface ZodDefLike {
  typeName?: string;
  values?: readonly string[];
  checks?: Array<{ kind: string; value: number }>;
  defaultValue?: () => unknown;
}
interface ZodFieldLike {
  _def?: ZodDefLike;
  unwrap?: () => ZodFieldLike;
}

function unwrapField(f: ZodFieldLike): ZodFieldLike {
  let cur = f;
  for (let i = 0; i < 6; i++) {
    const tn = cur._def?.typeName;
    if (tn === 'ZodOptional' || tn === 'ZodNullable' || tn === 'ZodDefault') {
      const u = cur.unwrap?.();
      if (!u) break;
      cur = u;
      continue;
    }
    break;
  }
  return cur;
}

function defaultFromField(field: ZodFieldLike): AnswerValue {
  const f = unwrapField(field);
  const tn = f._def?.typeName;
  if (tn === 'ZodBoolean') return false;
  if (tn === 'ZodNumber') {
    const checks = f._def?.checks;
    const minCheck = checks?.find((c) => c.kind === 'min');
    return typeof minCheck?.value === 'number' ? minCheck.value : 1;
  }
  if (tn === 'ZodArray') return [];
  if (tn === 'ZodEnum') {
    const vals = f._def?.values;
    return vals?.[0] ?? '';
  }
  return '';
}

export function getSchemaShape(schema: unknown): Record<string, ZodFieldLike> {
  return ((schema as { shape?: Record<string, ZodFieldLike> })?.shape) ?? {};
}

export function buildAnswersFromSchema(concerns: SkinConcernValue[]): Record<string, AnswerValue> {
  const questions = buildQuestionnaire(concerns);
  const schema = answersSchemaFor(questions);
  const shape = getSchemaShape(schema);
  const out: Record<string, AnswerValue> = {};
  for (const [key, field] of Object.entries(shape)) {
    out[key] = defaultFromField(field);
  }
  return out;
}

export function coerceAnswer(field: ZodFieldLike | undefined, raw: unknown): AnswerValue {
  if (!field) return typeof raw === 'string' ? raw : String(raw ?? '');
  const f = unwrapField(field);
  const tn = f._def?.typeName;
  if (tn === 'ZodBoolean') {
    if (typeof raw === 'boolean') return raw;
    const s = String(raw).toLowerCase();
    return s === 'yes' || s === 'true' || s === '1' || raw === 1;
  }
  if (tn === 'ZodNumber') {
    const n = Number(raw);
    return Number.isFinite(n) ? n : 0;
  }
  if (tn === 'ZodArray') {
    return Array.isArray(raw) ? raw.map(String) : [];
  }
  return typeof raw === 'string' ? raw : String(raw ?? '');
}

// --- Validation (unchanged logic, but now receives correctly-typed defaults) ---
export function validateDraft(
  concerns: SkinConcernValue[],
  otherConcern: string,
  answers: Record<string, AnswerValue>,
): { ok: boolean; error?: string; issues?: Record<string, string[] | undefined> } {
  if (concerns.length === 0) return { ok: false, error: 'Pick at least one concern.' };
  if (concerns.length > 6) return { ok: false, error: 'Pick up to 6 concerns.' };
  if (concerns.includes('OTHER') && !otherConcern.trim()) {
    return { ok: false, error: 'Describe your concern since you picked "Other".', issues: { otherConcern: ['Required'] } };
  }
  const schema = answersSchemaFor(buildQuestionnaire(concerns));
  const parsed = schema.safeParse(answers);
  if (!parsed.success) {
    return { ok: false, error: 'Some answers need attention.', issues: parsed.error.flatten().fieldErrors };
  }
  return { ok: true };
}

export const IMAGE_KINDS: ReadonlyArray<{ value: string; label: string; hint: string }> = [
  { value: 'FRONT', label: 'Front view', hint: 'Straight-on, good light' },
  { value: 'CLOSE_UP', label: 'Close-up', hint: 'Fill the frame with the area' },
  { value: 'OTHER', label: 'Other angle', hint: 'Side, top, or comparison' },
];

export const RED_FLAG_COPY: Record<string, string> = {
  MOLE_CHANGE_OR_BLEEDING: 'A mole that is changing or bleeding needs urgent eyes on it.',
  FEVER_WITH_RASH: 'A rash with fever should be assessed promptly.',
  POSSIBLE_JOINT_INVOLVEMENT: 'Skin issues with joint pain may need a broader workup.',
  SEVERE_SYMPTOMS: 'You rated symptoms as severe — please prioritise this.',
};
