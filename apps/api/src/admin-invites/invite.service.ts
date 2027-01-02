import {
  BadRequestException, ConflictException, ForbiddenException,
  Injectable, NotFoundException, ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';
import { decryptAesGcm } from '../common/crypto';
import { CreateInviteInput, RedeemInviteInput, AdminRoleValue } from './dto/invite.dto';

const PHONE_TRIES = 6;
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32Decode(input: string): Buffer {
  const clean = input.replace(/=+$/g, '').toUpperCase();
  let bits = 0, value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = B32.indexOf(ch);
    if (idx < 0) continue;
    value = (value << 5) | idx; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 0xff); bits -= 8; }
  }
  return Buffer.from(out);
}
function verifyTotp(secretBase32: string, code: string, windowSteps = 1): boolean {
  if (!/^\d{6}$/.test(code)) return false;
  const key = base32Decode(secretBase32);
  if (key.length === 0) return false;
  const counter = Math.floor(Date.now() / 1000 / 30);
  for (let d = -windowSteps; d <= windowSteps; d++) {
    const c = counter + d;
    const buf = Buffer.alloc(8);
    buf.writeUInt32BE(Math.floor(c / 0x100000000) >>> 0, 0);
    buf.writeUInt32BE((c >>> 0) & 0xffffffff, 4);
    const h = createHmac('sha1', key).update(buf).digest();
    const off = h.readUInt8(h.length - 1) & 0x0f;
    const bin = ((h.readUInt8(off) & 0x7f) << 24) | ((h.readUInt8(off + 1) & 0xff) << 16) | ((h.readUInt8(off + 2) & 0xff) << 8) | ((h.readUInt8(off + 3) & 0xff));
    const otp = String(bin % 1000000).padStart(6, '0');
    if (timingSafeEqual(Buffer.from(otp, 'utf8'), Buffer.from(code, 'utf8'))) return true;
  }
  return false;
}

@Injectable()
export class InviteService {
  constructor(private readonly prisma: PrismaService, private readonly config: ConfigService) {}

  private hashPassword(password: string): string {
    const salt = randomBytes(16);
    const hash = scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
    return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
  }
  private sha256(value: string): string { return createHash('sha256').update(value).digest('hex'); }
  private syntheticPhone(): string {
    const rb = randomBytes(10); let d = ''; for (let i = 0; i < 10; i++) d += String(rb.readUInt8(i) % 10);
    return `+91${d}`;
  }
  private encKey(): string { return this.config.getOrThrow<string>('ADMIN_TOTP_ENC_KEY'); }

  private async credOf(userId: string) {
    const c = await this.prisma.adminCredential.findUnique({ where: { userId } });
    if (!c) throw new ForbiddenException({ code: 'NOT_AN_ADMIN', message: 'Not an admin' });
    return c;
  }
  private async assertSuperAdmin(userId: string) {
    const c = await this.credOf(userId);
    if (c.role !== 'SUPER_ADMIN') throw new ForbiddenException({ code: 'SUPER_ADMIN_REQUIRED', message: 'Super-admin required' });
    if (c.status !== 'ACTIVE') throw new ForbiddenException({ code: 'ADMIN_SUSPENDED', message: 'Account suspended' });
    return c;
  }
  private async assertStepUp(actorUserId: string, code?: string) {
    if (!code) throw new BadRequestException({ code: 'STEP_UP_REQUIRED', message: '6-digit TOTP required to mint a super-admin invite' });
    const cred = await this.prisma.adminCredential.findUnique({ where: { userId: actorUserId } });
    if (!cred || !cred.totpEnabled || !cred.totpSecretEnc) throw new ForbiddenException({ code: 'STEP_UP_UNAVAILABLE', message: 'Enroll 2FA before minting a super-admin' });
    const secret = decryptAesGcm(cred.totpSecretEnc, this.encKey());
    if (!verifyTotp(secret, code)) throw new ForbiddenException({ code: 'STEP_UP_FAILED', message: 'Invalid step-up code' });
  }

  private async audit(p: { action: string; resourceType: string; resourceId?: string | null; actorId?: string | null; subjectUserId?: string | null; ip?: string | null; metadata?: Prisma.InputJsonObject }) {
    await this.prisma.auditLog.create({ data: { action: p.action, resourceType: p.resourceType, resourceId: p.resourceId ?? null, actorId: p.actorId ?? null, actorRole: 'ADMIN', subjectUserId: p.subjectUserId ?? null, ip: p.ip ?? null, metadata: p.metadata ?? {} } });
  }

  async mint(actorUserId: string, input: CreateInviteInput, ip?: string) {
    await this.assertSuperAdmin(actorUserId);
    if (input.role === 'SUPER_ADMIN') await this.assertStepUp(actorUserId, input.stepUpTotpCode);
    const code = randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + input.ttlHours * 3_600_000);
    const invite = await this.prisma.adminInvite.create({ data: { codeHash: this.sha256(code), role: input.role, email: input.email, createdByUserId: actorUserId, expiresAt } });
    await this.audit({ action: 'admin.invite.created', resourceType: 'admin_invite', resourceId: invite.id, actorId: actorUserId, ip: ip ?? null, metadata: { role: input.role, emailBound: !!input.email, ttlHours: input.ttlHours } });
    return { id: invite.id, code, role: invite.role, email: invite.email, expiresAt: invite.expiresAt.toISOString() };
  }

  async listInvites(actorUserId: string) {
    await this.assertSuperAdmin(actorUserId);
    const rows = await this.prisma.adminInvite.findMany({ orderBy: { createdAt: 'desc' }, take: 200 });
    const ids = new Set<string>(); rows.forEach((r) => { ids.add(r.createdByUserId); if (r.usedByUserId) ids.add(r.usedByUserId); });
    const users = await this.prisma.user.findMany({ where: { id: { in: [...ids] } }, select: { id: true, email: true } });
    const byId = new Map(users.map((u) => [u.id, u.email ?? null]));
    return rows.map((r) => ({ id: r.id, role: r.role, email: r.email, expiresAt: r.expiresAt.toISOString(), createdAt: r.createdAt.toISOString(), usedAt: r.usedAt ? r.usedAt.toISOString() : null, revokedAt: r.revokedAt ? r.revokedAt.toISOString() : null, status: r.revokedAt ? 'REVOKED' : r.usedAt ? 'USED' : r.expiresAt < new Date() ? 'EXPIRED' : 'OUTSTANDING', createdByEmail: byId.get(r.createdByUserId) ?? null, usedByEmail: r.usedByUserId ? byId.get(r.usedByUserId) ?? null : null }));
  }

  async revoke(inviteId: string, actorUserId: string, ip?: string) {
    await this.assertSuperAdmin(actorUserId);
    const res = await this.prisma.adminInvite.updateMany({ where: { id: inviteId, usedAt: null, revokedAt: null }, data: { revokedAt: new Date() } });
    if (res.count === 0) throw new NotFoundException({ code: 'INVITE_NOT_REVOCABLE', message: 'Invite not found or already consumed' });
    await this.audit({ action: 'admin.invite.revoked', resourceType: 'admin_invite', resourceId: inviteId, actorId: actorUserId, ip: ip ?? null });
    return { ok: true as const };
  }

  async redeem(input: RedeemInviteInput, ip?: string) {
    const codeHash = this.sha256(input.code);
    const invite = await this.prisma.adminInvite.findUnique({ where: { codeHash } });
    const fail = (code: string, message: string): never => {
      void this.audit({ action: 'admin.invite.redeem.failed', resourceType: 'admin_invite', resourceId: invite?.id ?? null, ip: ip ?? null, metadata: { code, email: input.email } });
      throw new BadRequestException({ code, message });
    };
    if (!invite) fail('INVITE_INVALID', 'Invalid invite code');
    if (invite!.revokedAt) fail('INVITE_REVOKED', 'This invite was revoked');
    if (invite!.usedAt) fail('INVITE_USED', 'This invite was already used');
    if (invite!.expiresAt <= new Date()) fail('INVITE_EXPIRED', 'This invite has expired');
    if (invite!.email && invite!.email !== input.email) fail('INVITE_EMAIL_MISMATCH', 'This invite is bound to a different email');

    for (let attempt = 0; attempt < PHONE_TRIES; attempt++) {
      try {
        return await this.prisma.$transaction(async (tx) => {
          const user = await tx.user.create({ data: { phone: this.syntheticPhone(), email: input.email, role: 'ADMIN', adminCredential: { create: { passwordHash: this.hashPassword(input.password), role: invite!.role } } } });
          const claimed = await tx.adminInvite.updateMany({ where: { id: invite!.id, usedAt: null, revokedAt: null, expiresAt: { gt: new Date() } }, data: { usedAt: new Date(), usedByUserId: user.id } });
          if (claimed.count !== 1) throw new BadRequestException({ code: 'INVITE_USED', message: 'This invite was already used' });
          await tx.auditLog.create({ data: { action: 'admin.invite.redeemed', resourceType: 'admin_invite', resourceId: invite!.id, actorId: null, actorRole: 'ADMIN', subjectUserId: user.id, ip: ip ?? null, metadata: { role: invite!.role, email: input.email, invitedBy: invite!.createdByUserId } } });
          await tx.notification.create({ data: { userId: invite!.createdByUserId, channel: 'INAPP', template: 'admin.invite.redeemed', payload: { email: input.email, role: invite!.role }, status: 'SENT' } });
          return { ok: true as const, email: input.email, role: invite!.role };
        });
      } catch (e: unknown) {
        const err = e as { code?: string; status?: number; meta?: { target?: unknown } }; const target = String(err?.meta?.target ?? '');
        if (err?.code === 'P2002' && /email/i.test(target)) throw new ConflictException({ code: 'EMAIL_TAKEN', message: 'An account with this email already exists' });
        if (err?.code === 'P2002' && /phone/i.test(target) && attempt < PHONE_TRIES - 1) continue;
        if (err?.status === 400) throw e;
        throw e;
      }
    }
    throw new ServiceUnavailableException({ code: 'REDEEM_RETRY_EXHAUSTED', message: 'Could not provision, try again' });
  }

  async listAdmins(actorUserId: string) {
    await this.assertSuperAdmin(actorUserId);
    const creds = await this.prisma.adminCredential.findMany({ include: { user: { select: { id: true, email: true, status: true, createdAt: true } } }, orderBy: { createdAt: 'asc' } });
    return creds.map((c) => ({ userId: c.userId, email: c.user?.email ?? null, accountStatus: c.user?.status ?? null, role: c.role, status: c.status, totpEnabled: c.totpEnabled, lastLoginAt: c.lastLoginAt ? c.lastLoginAt.toISOString() : null, createdAt: c.createdAt.toISOString() }));
  }
  private async superAdminCount(excludeUserId?: string) {
    const where: Prisma.AdminCredentialWhereInput = { role: 'SUPER_ADMIN', status: 'ACTIVE' };
    if (excludeUserId) where.userId = { not: excludeUserId };
    return this.prisma.adminCredential.count({ where });
  }
  async setRole(targetUserId: string, role: AdminRoleValue, actorUserId: string, ip?: string) {
    await this.assertSuperAdmin(actorUserId);
    const target = await this.credOf(targetUserId);
    if (target.userId === actorUserId && role !== 'SUPER_ADMIN') throw new BadRequestException({ code: 'CANNOT_DEMOTE_SELF', message: 'You cannot demote yourself' });
    if (target.role === 'SUPER_ADMIN' && role !== 'SUPER_ADMIN' && (await this.superAdminCount(targetUserId)) === 0) throw new BadRequestException({ code: 'LAST_SUPER_ADMIN', message: 'Cannot demote the last active super-admin' });
    await this.prisma.adminCredential.update({ where: { userId: targetUserId }, data: { role } });
    await this.audit({ action: 'admin.role.changed', resourceType: 'admin_credential', resourceId: targetUserId, actorId: actorUserId, subjectUserId: targetUserId, ip: ip ?? null, metadata: { from: target.role, to: role } });
    return { ok: true as const, role };
  }
  async setStatus(targetUserId: string, status: 'ACTIVE' | 'SUSPENDED', actorUserId: string, ip?: string) {
    await this.assertSuperAdmin(actorUserId);
    const target = await this.credOf(targetUserId);
    if (target.userId === actorUserId && status === 'SUSPENDED') throw new BadRequestException({ code: 'CANNOT_SUSPEND_SELF', message: 'You cannot suspend yourself' });
    if (target.role === 'SUPER_ADMIN' && target.status === 'ACTIVE' && status === 'SUSPENDED' && (await this.superAdminCount(targetUserId)) === 0) throw new BadRequestException({ code: 'LAST_SUPER_ADMIN', message: 'Cannot suspend the last active super-admin' });
    await this.prisma.adminCredential.update({ where: { userId: targetUserId }, data: { status } });
    await this.audit({ action: status === 'SUSPENDED' ? 'admin.suspended' : 'admin.reactivated', resourceType: 'admin_credential', resourceId: targetUserId, actorId: actorUserId, subjectUserId: targetUserId, ip: ip ?? null });
    return { ok: true as const, status };
  }
}