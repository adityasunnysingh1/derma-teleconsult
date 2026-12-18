import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, SkinConcern } from '@prisma/client';
import {
  answersSchemaFor,
  buildQuestionnaire,
  IMAGE_GUIDELINES,
  INTAKE_DISCLAIMER,
  QUESTIONNAIRE_VERSION,
  skinConcernSchema,
} from '@derma/contracts';
import type {
  AssessmentCreateInput,
  AssessmentListQuery,
  AssessmentUpdateInput,
  SkinConcernValue,
} from '@derma/contracts';
import { MedicalAccessService } from '../access/medical-access.service';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';

type Assessment = Prisma.SkinAssessmentGetPayload<Record<string, never>>;

function toDto(a: Assessment) {
  return {
    id: a.id,
    patientId: a.patientId,
    concerns: a.concerns,
    otherConcern: a.otherConcern,
    questionnaireVersion: a.questionnaireVersion,
    answers: a.answers,
    status: a.status,
    redFlags: a.redFlags,
    submittedAt: a.submittedAt?.toISOString() ?? null,
    consultationId: a.consultationId,
    createdAt: a.createdAt.toISOString(),
    updatedAt: a.updatedAt.toISOString(),
  };
}

// Conservative triage hints only - never a diagnosis (BR-08 support).
function computeRedFlags(concerns: SkinConcernValue[], answers: Record<string, unknown>): string[] {
  const flags: string[] = [];
  const isTrue = (k: string) => answers[k] === true;
  const num = (k: string) => (typeof answers[k] === 'number' ? (answers[k] as number) : 0);
  if (concerns.includes('MOLE_SPOT') && (isTrue('changing') || isTrue('bleeding'))) {
    flags.push('MOLE_CHANGE_OR_BLEEDING');
  }
  if ((concerns.includes('RASH') || concerns.includes('FUNGAL_INFECTION')) && isTrue('fever')) {
    flags.push('FEVER_WITH_RASH');
  }
  if (concerns.includes('PSORIASIS') && isTrue('jointPain')) flags.push('POSSIBLE_JOINT_INVOLVEMENT');
  if (num('severity') >= 9) flags.push('SEVERE_SYMPTOMS');
  return flags;
}

@Injectable()
export class AssessmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly access: MedicalAccessService,
  ) {}

  guidelines() {
    return IMAGE_GUIDELINES;
  }

  questionnaire(concernsParam?: string) {
    const raw = (concernsParam ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    const parsed = skinConcernSchema.array().min(1).max(6).safeParse(raw);
    if (!parsed.success) {
      throw new BadRequestException({ code: 'CONCERNS_INVALID', message: 'Provide 1-6 valid concerns' });
    }
    return {
      version: QUESTIONNAIRE_VERSION,
      concerns: parsed.data,
      questions: buildQuestionnaire(parsed.data),
      disclaimer: INTAKE_DISCLAIMER,
    };
  }

  private validate(concerns: SkinConcernValue[], otherConcern: string | null | undefined, answers: unknown) {
    if (concerns.includes('OTHER') && !otherConcern) {
      throw new BadRequestException({ code: 'OTHER_CONCERN_REQUIRED', message: 'Describe the concern when OTHER is selected' });
    }
    const schema = answersSchemaFor(buildQuestionnaire(concerns));
    const parsed = schema.safeParse(answers);
    if (!parsed.success) {
      throw new BadRequestException({
        code: 'ANSWERS_INVALID',
        message: 'Questionnaire answers are invalid or incomplete',
        issues: parsed.error.flatten().fieldErrors,
      });
    }
    return parsed.data as Record<string, unknown>;
  }

  async create(patientId: string, input: AssessmentCreateInput, ip?: string) {
    const answers = this.validate(input.concerns, input.otherConcern, input.answers);
    const a = await this.prisma.skinAssessment.create({
      data: {
        patientId,
        concerns: input.concerns as SkinConcern[],
        otherConcern: input.otherConcern ?? null,
        questionnaireVersion: QUESTIONNAIRE_VERSION,
        answers: answers as Prisma.InputJsonValue,
        status: 'DRAFT',
      },
    });
    await this.audit.log({
      actorId: patientId,
      actorRole: 'PATIENT',
      action: 'assessment.created',
      resourceType: 'assessment',
      resourceId: a.id,
      subjectUserId: patientId,
      ip,
    });
    return toDto(a);
  }

  async list(patientId: string, query: AssessmentListQuery) {
    const [items, total] = await this.prisma.$transaction([
      this.prisma.skinAssessment.findMany({
        where: { patientId },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.skinAssessment.count({ where: { patientId } }),
    ]);
    return { items: items.map(toDto), total, page: query.page, pageSize: query.pageSize };
  }

  async get(actor: AuthUser, id: string, ip?: string) {
    const a = await this.getOrThrow(id);
    await this.access.assertCanReadPatientRecord(actor, a.patientId);
    await this.audit.log({
      actorId: actor.id,
      actorRole: actor.role,
      action: 'assessment.read',
      resourceType: 'assessment',
      resourceId: a.id,
      subjectUserId: a.patientId,
      ip,
    });
    return toDto(a);
  }

  async update(patientId: string, id: string, input: AssessmentUpdateInput, ip?: string) {
    const a = await this.getOrThrow(id);
    await this.access.assertCanReadPatientRecord({ id: patientId, role: 'PATIENT' }, a.patientId);
    if (a.status !== 'DRAFT') {
      throw new ConflictException({ code: 'ASSESSMENT_LOCKED', message: 'Submitted assessments cannot be edited' });
    }
    const concerns = (input.concerns ?? a.concerns) as SkinConcernValue[];
    const otherConcern = input.otherConcern ?? a.otherConcern;
    const answers = this.validate(concerns, otherConcern, input.answers ?? a.answers);
    const updated = await this.prisma.skinAssessment.update({
      where: { id },
      data: {
        concerns: concerns as SkinConcern[],
        otherConcern: otherConcern ?? null,
        answers: answers as Prisma.InputJsonValue,
        questionnaireVersion: QUESTIONNAIRE_VERSION,
      },
    });
    await this.audit.log({
      actorId: patientId,
      actorRole: 'PATIENT',
      action: 'assessment.updated',
      resourceType: 'assessment',
      resourceId: id,
      subjectUserId: patientId,
      ip,
    });
    return toDto(updated);
  }

  async submit(patientId: string, id: string, ip?: string) {
    const a = await this.getOrThrow(id);
    await this.access.assertCanReadPatientRecord({ id: patientId, role: 'PATIENT' }, a.patientId);
    if (a.status !== 'DRAFT') {
      throw new ConflictException({ code: 'ASSESSMENT_LOCKED', message: 'Assessment already submitted' });
    }
    const concerns = a.concerns as SkinConcernValue[];
    const answers = this.validate(concerns, a.otherConcern, a.answers);
    const redFlags = computeRedFlags(concerns, answers);
    const updated = await this.prisma.skinAssessment.update({
      where: { id },
      data: { status: 'SUBMITTED', submittedAt: new Date(), redFlags },
    });
    await this.audit.log({
      actorId: patientId,
      actorRole: 'PATIENT',
      action: 'assessment.submitted',
      resourceType: 'assessment',
      resourceId: id,
      subjectUserId: patientId,
      ip,
      metadata: { redFlags },
    });
    return {
      ...toDto(updated),
      advice: redFlags.length > 0 ? 'URGENT_IN_PERSON_REVIEW' : 'PROCEED_TO_BOOKING',
      disclaimer: INTAKE_DISCLAIMER,
    };
  }

  private async getOrThrow(id: string): Promise<Assessment> {
    const a = await this.prisma.skinAssessment.findUnique({ where: { id } });
    if (!a) throw new NotFoundException({ code: 'ASSESSMENT_NOT_FOUND', message: 'Assessment not found' });
    return a;
  }
}