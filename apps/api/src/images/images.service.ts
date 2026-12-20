import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, SkinImageKind } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { IMAGE_LIMITS } from '@derma/contracts';
import type { ImageVariantValue, SkinImageKindValue } from '@derma/contracts';
import { MedicalAccessService } from '../access/medical-access.service';
import { AuditService } from '../audit/audit.service';
import type { AuthUser, UploadedFilePayload } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import { STORAGE } from '../storage/storage.types';
import type { StorageDriver } from '../storage/storage.types';
import { ImageProcessingService } from './image-processing';

type SkinImage = Prisma.SkinImageGetPayload<Record<string, never>>;

function toDto(i: SkinImage) {
  return {
    id: i.id,
    assessmentId: i.assessmentId,
    kind: i.kind,
    mimeType: i.mimeType,
    sizeBytes: i.sizeBytes,
    width: i.width,
    height: i.height,
    thumbWidth: i.thumbWidth,
    thumbHeight: i.thumbHeight,
    sha256: i.sha256,
    createdAt: i.createdAt.toISOString(),
    contentUrl: `/api/v1/images/${i.id}/content`,
    thumbnailUrl: `/api/v1/images/${i.id}/content?variant=thumbnail`,
  };
}

@Injectable()
export class ImagesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly access: MedicalAccessService,
    private readonly processing: ImageProcessingService,
    @Inject(STORAGE) private readonly storage: StorageDriver,
  ) {}

  private async authorizeAssessment(actor: AuthUser, assessmentId: string) {
    const a = await this.prisma.skinAssessment.findUnique({ where: { id: assessmentId } });
    if (!a) throw new NotFoundException({ code: 'ASSESSMENT_NOT_FOUND', message: 'Assessment not found' });
    await this.access.assertCanReadPatientRecord(actor, a.patientId);
    return a;
  }

  private async getReadyOrThrow(id: string): Promise<SkinImage> {
    const img = await this.prisma.skinImage.findUnique({ where: { id } });
    if (!img || img.status !== 'READY') {
      throw new NotFoundException({ code: 'IMAGE_NOT_FOUND', message: 'Image not found' });
    }
    return img;
  }

  async upload(
    actor: AuthUser,
    assessmentId: string,
    kind: SkinImageKindValue,
    file: UploadedFilePayload | undefined,
    ip?: string,
  ) {
    const assessment = await this.authorizeAssessment(actor, assessmentId);
    if (!file) throw new BadRequestException({ code: 'FILE_REQUIRED', message: 'Multipart field "file" is required' });

    const count = await this.prisma.skinImage.count({ where: { assessmentId, status: 'READY' } });
    if (count >= IMAGE_LIMITS.MAX_PER_ASSESSMENT) {
      throw new ConflictException({ code: 'IMAGE_LIMIT', message: 'Maximum images per assessment reached' });
    }

    const processed = await this.processing.process(file.buffer);

    // NFR-12: an identical retry returns the existing record instead of duplicating.
    const existing = await this.prisma.skinImage.findUnique({
      where: { assessmentId_sha256: { assessmentId, sha256: processed.sha256 } },
    });
    if (existing && existing.status === 'READY') {
      return { ...toDto(existing), deduplicated: true };
    }

    const id = randomUUID();
    const originalKey = `skin/${assessment.patientId}/${assessmentId}/${id}.jpg`;
    const thumbnailKey = `skin/${assessment.patientId}/${assessmentId}/${id}_thumb.jpg`;

    await this.storage.put(originalKey, processed.original, processed.mimeType);
    await this.storage.put(thumbnailKey, processed.thumbnail, processed.mimeType);

    const created = await this.prisma.skinImage.create({
      data: {
        id,
        assessmentId,
        patientId: assessment.patientId,
        kind: kind as SkinImageKind,
        status: 'READY',
        originalKey,
        thumbnailKey,
        mimeType: processed.mimeType,
        sizeBytes: processed.sizeBytes,
        width: processed.width,
        height: processed.height,
        thumbWidth: processed.thumbWidth,
        thumbHeight: processed.thumbHeight,
        sha256: processed.sha256,
      },
    });

    await this.audit.log({
      actorId: actor.id,
      actorRole: actor.role,
      action: 'image.uploaded',
      resourceType: 'image',
      resourceId: created.id,
      subjectUserId: assessment.patientId,
      ip,
      metadata: { assessmentId, kind, sizeBytes: processed.sizeBytes, width: processed.width, height: processed.height },
    });

    return { ...toDto(created), deduplicated: false };
  }

  async list(actor: AuthUser, assessmentId: string) {
    await this.authorizeAssessment(actor, assessmentId);
    const items = await this.prisma.skinImage.findMany({
      where: { assessmentId, status: 'READY' },
      orderBy: { createdAt: 'asc' },
    });
    return { items: items.map(toDto), total: items.length };
  }

  async content(actor: AuthUser, id: string, variant: ImageVariantValue, ip?: string) {
    const img = await this.getReadyOrThrow(id);
    await this.access.assertCanReadPatientRecord(actor, img.patientId);
    const key = variant === 'thumbnail' ? img.thumbnailKey : img.originalKey;
    const body = await this.storage.get(key);
    // NFR-08: every clinical image read is audited.
    await this.audit.log({
      actorId: actor.id,
      actorRole: actor.role,
      action: 'image.accessed',
      resourceType: 'image',
      resourceId: img.id,
      subjectUserId: img.patientId,
      ip,
      metadata: { variant },
    });
    return { body, mimeType: img.mimeType };
  }

  async remove(actor: AuthUser, id: string, ip?: string) {
    const img = await this.getReadyOrThrow(id);
    await this.access.assertCanReadPatientRecord(actor, img.patientId);
    const updated = await this.prisma.skinImage.update({ where: { id }, data: { status: 'DELETED' } });
    await this.storage.delete(img.originalKey);
    await this.storage.delete(img.thumbnailKey);
    await this.audit.log({
      actorId: actor.id,
      actorRole: actor.role,
      action: 'image.deleted',
      resourceType: 'image',
      resourceId: img.id,
      subjectUserId: img.patientId,
      ip,
    });
    return { id: updated.id, status: updated.status };
  }
}