import { describe, expect, it } from 'vitest';
import { answersSchemaFor, buildQuestionnaire, skinConcernSchema } from '@derma/contracts';
import type { SkinConcernValue } from '@derma/contracts';
import {
  buildAnswersFromSchema, coerceAnswer, concernLabel,
  getSchemaShape, questionControl, validateDraft,
} from './intake';
import type { Question } from './care-api';

const combos: SkinConcernValue[][] = [
  ['ACNE'],
  ['ACNE', 'MOLE_SPOT'],
  ['RASH', 'FUNGAL_INFECTION'],
  ['PSORIASIS'],
  ['HAIR_LOSS', 'PIGMENTATION', 'ECZEMA'],
  ['OTHER'],
];

describe('schema-derived defaults satisfy the real schema', () => {
  for (const concerns of combos) {
    it(`concerns=${concerns.join('+')}`, () => {
      const answers = buildAnswersFromSchema(concerns);
      const questions = buildQuestionnaire(concerns);
      expect(questions.length).toBeGreaterThan(0);
      expect(Object.keys(answers)).toHaveLength(questions.length);
      const schema = answersSchemaFor(questions);
      const parsed = schema.safeParse(answers);
      if (!parsed.success) {
        throw new Error(
          `schema rejected defaults for ${concerns.join(',')}: ` +
          JSON.stringify(parsed.error.flatten().fieldErrors),
        );
      }
      expect(parsed.success).toBe(true);
    });
  }
});

describe('questionControl classifies every real question into a known widget', () => {
  it('covers the full taxonomy', () => {
    const seen = new Set<string>();
    for (const concerns of combos) {
      for (const q of buildQuestionnaire(concerns) as unknown as Question[]) {
        const c = questionControl(q);
        expect(['choice', 'multi', 'toggle', 'number', 'text']).toContain(c);
        seen.add(c);
      }
    }
    expect(seen.size).toBeGreaterThan(1);
  });
});

describe('coerceAnswer maps raw UI values to schema types', () => {
  it('coerces "Yes"/"No" strings to boolean for ZodBoolean fields', () => {
    const concerns: SkinConcernValue[] = ['ACNE'];
    const schema = answersSchemaFor(buildQuestionnaire(concerns));
    const shape = getSchemaShape(schema);
    // Find a boolean field (e.g. itching)
    const boolKey = Object.keys(shape).find((k) => {
      const f = shape[k];
      return f?._def?.typeName === 'ZodBoolean' ||
        (f?._def?.typeName === 'ZodOptional' && f.unwrap?.()?._def?.typeName === 'ZodBoolean');
    });
    if (boolKey) {
      expect(coerceAnswer(shape[boolKey], 'Yes')).toBe(true);
      expect(coerceAnswer(shape[boolKey], 'No')).toBe(false);
      expect(coerceAnswer(shape[boolKey], true)).toBe(true);
    }
  });

  it('coerces numeric strings to number for ZodNumber fields', () => {
    const concerns: SkinConcernValue[] = ['ACNE'];
    const schema = answersSchemaFor(buildQuestionnaire(concerns));
    const shape = getSchemaShape(schema);
    const numKey = Object.keys(shape).find((k) => {
      const f = shape[k];
      return f?._def?.typeName === 'ZodNumber' ||
        (f?._def?.typeName === 'ZodOptional' && f.unwrap?.()?._def?.typeName === 'ZodNumber');
    });
    if (numKey) {
      expect(coerceAnswer(shape[numKey], '5')).toBe(5);
      expect(coerceAnswer(shape[numKey], 3)).toBe(3);
    }
  });
});

describe('validateDraft mirrors server rules', () => {
  it('rejects empty concerns', () => {
    const none: SkinConcernValue[] = [];
    expect(validateDraft(none, '', {}).ok).toBe(false);
  });

  it('rejects OTHER without description', () => {
    const other: SkinConcernValue[] = ['OTHER'];
    const answers = buildAnswersFromSchema(other);
    expect(validateDraft(other, '', answers).error).toContain('Describe');
  });

  it('accepts a fully-built schema-default draft', () => {
    const concerns: SkinConcernValue[] = ['ACNE', 'MOLE_SPOT'];
    const answers = buildAnswersFromSchema(concerns);
    const result = validateDraft(concerns, '', answers);
    expect(result.ok).toBe(true);
  });

  it('flags incomplete answers with field errors', () => {
    const concerns: SkinConcernValue[] = ['ACNE'];
    const r = validateDraft(concerns, '', {});
    expect(r.ok).toBe(false);
    expect(Object.keys(r.issues ?? {}).length).toBeGreaterThan(0);
  });
});

describe('concernLabel + enum source', () => {
  it('prettifies enum values', () => {
    expect(concernLabel('MOLE_SPOT')).toBe('Mole Spot');
    expect(concernLabel('ACNE')).toBe('Acne');
  });
  it('exposes the same enum the server validates', () => {
    expect(skinConcernSchema.options).toContain('ACNE');
    expect(skinConcernSchema.options).toContain('OTHER');
  });
});
