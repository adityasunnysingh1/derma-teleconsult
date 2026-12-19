import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import { CHAT_LIMITS, CHAT_TEMPLATES } from '@derma/contracts';
import type { ChatListQuery, HistoryQuery } from '@derma/contracts';
import { AuditService } from '../audit/audit.service';
import type { AuthUser, UploadedFilePayload } from '../auth/auth.types';
import { ImageProcessingService } from '../images/image-processing';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { STORAGE } from '../storage/storage.types';
import type { StorageDriver } from '../storage/storage.types';

const OPEN_STATUSES = ['BOOKED', 'ACCEPTED', 'SCHEDULED', 'IN_PROGRESS'];

type ConsWithAppt = Prisma.ConsultationGetPayload<{ include: { appointment: true } }>;
type Msg = Prisma.ChatMessageGetPayload<Record<string, never>>;
type Att = Prisma.ChatAttachmentGetPayload<Record<string, never>>;

function isPdf(buf: Buffer): boolean {
  return buf.length >= 5 && buf.toString('ascii', 0, 5) === '%PDF-';
}
function isRaster(buf: Buffer): boolean {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true;
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return true;
  return buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP';
}

@Injectable()
export class ChatService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly processing: ImageProcessingService,
    @Inject(STORAGE) private readonly storage: StorageDriver,
  ) {}

  private async load(actor: AuthUser, consultationId: string): Promise<ConsWithAppt> {
    const c = await this.prisma.consultation.findUnique({ where: { id: consultationId }, include: { appointment: true } });
    if (!c) throw new NotFoundException({ code: 'CONSULTATION_NOT_FOUND', message: 'Consultation not found' });
    if (actor.id !== c.patientId && actor.id !== c.doctorId) {
      throw new ForbiddenException({ code: 'NOT_A_PARTICIPANT', message: 'Only the patient and treating doctor may access this chat' });
    }
    return c;
  }

  private assertOpen(c: ConsWithAppt) {
    if (!OPEN_STATUSES.includes(c.appointment.status)) {
      throw new ConflictException({ code: 'CHAT_CLOSED', message: 'Chat is closed for this consultation' });
    }
  }

  private msgDto(m: Msg) {
    return {
      id: m.id, consultationId: m.consultationId, senderId: m.senderId, senderRole: m.senderRole,
      kind: m.kind, body: m.body, attachmentId: m.attachmentId, createdAt: m.createdAt.toISOString(),
      attachmentUrl: m.attachmentId ? '/api/v1/chat/attachments/' + m.attachmentId + '/content' : null,
    };
  }

  private async notifyRecipient(c: ConsWithAppt, actor: AuthUser, template: string, payload: Record<string, unknown>) {
    const recipient = actor.id === c.patientId ? c.doctorId : c.patientId;
    await this.notifications.dispatch(recipient, 'PUSH', template, payload);
  }

  async sendText(actor: AuthUser, consultationId: string, text: string, ip?: string) {
    const c = await this.load(actor, consultationId);
    this.assertOpen(c);
    const m = await this.prisma.chatMessage.create({
      data: { consultationId, senderId: actor.id, senderRole: actor.role, kind: 'TEXT', body: text },
    });
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'chat.message_sent', resourceType: 'consultation', resourceId: consultationId, subjectUserId: c.patientId, ip, metadata: { kind: 'TEXT' } });
    await this.notifyRecipient(c, actor, actor.role === 'DOCTOR' ? CHAT_TEMPLATES.MESSAGE_PATIENT : CHAT_TEMPLATES.MESSAGE_DOCTOR, { consultationId, messageId: m.id });
    return this.msgDto(m);
  }

  async sendAttachment(actor: AuthUser, consultationId: string, file: UploadedFilePayload | undefined, ip?: string) {
    const c = await this.load(actor, consultationId);
    this.assertOpen(c);
    if (!file) throw new BadRequestException({ code: 'FILE_REQUIRED', message: 'Multipart field "file" is required' });
    if (file.buffer.length > CHAT_LIMITS.MAX_BYTES) throw new BadRequestException({ code: 'FILE_TOO_LARGE', message: 'Maximum attachment size is 10 MB' });

    let stored: Buffer; let mime: string; let width: number | null = null; let height: number | null = null;
    let thumb: Buffer | null = null; let kind: 'IMAGE' | 'DOCUMENT';
    if (isRaster(file.buffer)) {
      const p = await this.processing.process(file.buffer);
      stored = p.original; mime = p.mimeType; width = p.width; height = p.height; thumb = p.thumbnail; kind = 'IMAGE';
    } else if (isPdf(file.buffer)) {
      stored = file.buffer; mime = 'application/pdf'; kind = 'DOCUMENT';
    } else {
      throw new UnsupportedMediaTypeException({ code: 'UNSUPPORTED_ATTACHMENT', message: 'Only JPEG, PNG, WebP or PDF attachments are accepted' });
    }

    const sha = createHash('sha256').update(stored).digest('hex');
    let att: Att | null = await this.prisma.chatAttachment.findUnique({ where: { consultationId_sha256: { consultationId, sha256: sha } } });
    if (!att) {
      const id = randomUUID();
      const ext = kind === 'IMAGE' ? 'jpg' : 'pdf';
      const key = 'chat/' + consultationId + '/' + id + '.' + ext;
      const thumbKey = thumb ? 'chat/' + consultationId + '/' + id + '_thumb.jpg' : null;
      await this.storage.put(key, stored, mime);
      if (thumb && thumbKey) await this.storage.put(thumbKey, thumb, 'image/jpeg');
      att = await this.prisma.chatAttachment.create({
        data: { id, consultationId, uploaderId: actor.id, storageKey: key, thumbnailKey: thumbKey, mimeType: mime, sizeBytes: stored.length, width, height, sha256: sha },
      });
    }
    const m = await this.prisma.chatMessage.create({
      data: { consultationId, senderId: actor.id, senderRole: actor.role, kind, attachmentId: att.id },
    });
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'chat.attachment_sent', resourceType: 'consultation', resourceId: consultationId, subjectUserId: c.patientId, ip, metadata: { kind, sizeBytes: att.sizeBytes } });
    await this.notifyRecipient(c, actor, actor.role === 'DOCTOR' ? CHAT_TEMPLATES.MESSAGE_PATIENT : CHAT_TEMPLATES.MESSAGE_DOCTOR, { consultationId, messageId: m.id });
    return this.msgDto(m);
  }

  async listMessages(actor: AuthUser, consultationId: string, query: ChatListQuery) {
    const c = await this.load(actor, consultationId);
    const rows = await this.prisma.chatMessage.findMany({
      where: { consultationId, ...(query.after ? { createdAt: { gt: new Date(query.after) } } : {}) },
      orderBy: { createdAt: 'asc' }, take: query.limit,
    });
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'chat.read', resourceType: 'consultation', resourceId: consultationId, subjectUserId: c.patientId });
    return { items: rows.map((m) => this.msgDto(m)), chatOpen: OPEN_STATUSES.includes(c.appointment.status) };
  }

  async requestImages(actor: AuthUser, consultationId: string, note: string | undefined, ip?: string) {
    const c = await this.load(actor, consultationId);
    if (actor.role !== 'DOCTOR' || actor.id !== c.doctorId) {
      throw new ForbiddenException({ code: 'NOT_TREATING_DOCTOR', message: 'Only the treating doctor may request images' });
    }
    this.assertOpen(c);
    const m = await this.prisma.chatMessage.create({
      data: { consultationId, senderId: actor.id, senderRole: 'DOCTOR', kind: 'IMAGE_REQUEST', body: note ?? null },
    });
    await this.audit.log({ actorId: actor.id, actorRole: 'DOCTOR', action: 'chat.images_requested', resourceType: 'consultation', resourceId: consultationId, subjectUserId: c.patientId, ip });
    await this.notifications.dispatch(c.patientId, 'PUSH', CHAT_TEMPLATES.IMAGES_REQUESTED_PATIENT, { consultationId, note: note ?? null });
    return this.msgDto(m);
  }

  async attachmentContent(actor: AuthUser, attachmentId: string, variant: 'original' | 'thumbnail', ip?: string) {
    const att = await this.prisma.chatAttachment.findUnique({ where: { id: attachmentId } });
    if (!att) throw new NotFoundException({ code: 'ATTACHMENT_NOT_FOUND', message: 'Attachment not found' });
    const c = await this.load(actor, att.consultationId);
    const key = variant === 'thumbnail' && att.thumbnailKey ? att.thumbnailKey : att.storageKey;
    const body = await this.storage.get(key);
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'chat.attachment_read', resourceType: 'consultation', resourceId: att.consultationId, subjectUserId: c.patientId, ip, metadata: { attachmentId, variant } });
    return { body, mimeType: key === att.storageKey ? att.mimeType : 'image/jpeg' };
  }

  /** FR-26 consultation history, scoped to the caller. */
  async history(actor: AuthUser, query: HistoryQuery) {
    if (actor.role !== 'PATIENT' && actor.role !== 'DOCTOR') {
      throw new ForbiddenException({ code: 'FORBIDDEN_ROLE', message: 'History is available to patients and doctors only' });
    }
    const where: Prisma.ConsultationWhereInput = {
      ...(actor.role === 'DOCTOR' ? { doctorId: actor.id } : { patientId: actor.id }),
      appointment: { status: { in: ['COMPLETED', 'CANCELLED', 'NO_SHOW'] } },
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.consultation.findMany({
        where, skip: (query.page - 1) * query.pageSize, take: query.pageSize, orderBy: { createdAt: 'desc' },
        include: { doctor: { select: { name: true, specialization: true } }, appointment: true, _count: { select: { prescriptions: true } } },
      }),
      this.prisma.consultation.count({ where }),
    ]);
    const names = new Map<string, string>();
    if (actor.role === 'DOCTOR' && rows.length > 0) {
      const ids = [...new Set(rows.map((r) => r.patientId))];
      const profiles = await this.prisma.patientProfile.findMany({ where: { userId: { in: ids } }, select: { userId: true, name: true } });
      for (const p of profiles) names.set(p.userId, p.name);
    }
    return {
      items: rows.map((r) => ({
        consultationId: r.id, appointmentId: r.appointmentId, status: r.appointment.status, type: r.type,
        startsAt: r.appointment.startsAt.toISOString(), completedAt: r.completedAt?.toISOString() ?? null,
        doctorName: r.doctor.name, specialization: r.doctor.specialization,
        patientId: r.patientId, patientName: names.get(r.patientId) ?? null,
        diagnosis: r.diagnosis, prescriptionCount: r._count.prescriptions,
      })),
      total, page: query.page, pageSize: query.pageSize,
    };
  }
}