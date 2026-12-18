import { ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Prisma, Role } from '@prisma/client';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { RegisterProfileInput } from '@derma/contracts';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { toPublicUser, UsersService, UserWithProfile } from '../users/users.service';
import { JWT_AUDIENCE, JWT_ISSUER } from './auth.constants';
import { OtpService } from './otp.service';

const ACCESS_TTL_SECONDS = 900; // 15 minutes (FR-02 session expiry)
const REFRESH_TTL_DAYS = 30;

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly otp: OtpService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
    private readonly users: UsersService,
  ) {}

  requestOtp(phone: string, ip?: string) {
    return this.otp.request(phone, ip);
  }

  async verifyRegistrationToken(registrationToken: string): Promise<string> {
    let payload: { sub: string; typ: string };
    try {
      payload = await this.jwt.verifyAsync<{ sub: string; typ: string }>(
        registrationToken,
        this.verifyOptions(),
      );
    } catch {
      throw new UnauthorizedException({
        code: 'REGISTRATION_TOKEN_INVALID',
        message: 'Registration token invalid or expired',
      });
    }
    if (payload.typ !== 'registration' || typeof payload.sub !== 'string') {
      throw new UnauthorizedException({ code: 'REGISTRATION_TOKEN_INVALID', message: 'Wrong token type' });
    }
    return payload.sub;
  }

  async verifyOtp(phone: string, code: string, ip?: string) {
    await this.otp.verify(phone, code, ip);
    const user = await this.users.findByPhone(phone);
    if (user) return this.loginViaOtp(user, ip);
    const registrationToken = await this.jwt.signAsync(
      { sub: phone, typ: 'registration' },
      { expiresIn: '10m' },
    );
    return { isNewUser: true as const, registrationRequired: true as const, registrationToken };
  }

  // OTP login is for patients/doctors only. Admins MUST use email+password+MFA (FR-38).
  async loginViaOtp(user: UserWithProfile, ip?: string) {
    if (user.role === 'ADMIN') {
      throw new ForbiddenException({
        code: 'ADMIN_PASSWORD_LOGIN_REQUIRED',
        message: 'Admins must sign in with email, password and MFA',
      });
    }
    if (user.status !== 'ACTIVE') {
      throw new ForbiddenException({ code: 'ACCOUNT_INACTIVE', message: 'Account is not active' });
    }
    return this.issueLogin(user, ip);
  }

  async register(registrationToken: string, profile: RegisterProfileInput, ip?: string) {
    const phone = await this.verifyRegistrationToken(registrationToken);
    const existing = await this.users.findByPhone(phone);
    if (existing) return this.loginViaOtp(existing, ip);

    let user: UserWithProfile;
    try {
      user = await this.users.createPatient(phone, profile, ip);
    } catch (e) {
      // Concurrent double-submit: unique phone constraint wins, second call logs in.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        const again = await this.users.findByPhone(phone);
        if (again) return this.loginViaOtp(again, ip);
      }
      throw e;
    }
    const tokens = await this.issueTokens(user);
    return { isNewUser: true as const, ...tokens, user: toPublicUser(user) };
  }

  async refresh(refreshToken: string, ip?: string) {
    const row = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: sha256(refreshToken) },
      include: { user: { include: { patientProfile: true } } },
    });
    if (!row || row.expiresAt.getTime() < Date.now()) {
      throw new UnauthorizedException({ code: 'REFRESH_INVALID', message: 'Refresh token invalid or expired' });
    }
    if (row.revokedAt) {
      // Reuse of a rotated token = likely theft: kill the whole family.
      await this.revokeFamily(row.familyId);
      await this.audit.log({
        actorId: row.userId,
        actorRole: row.user.role,
        action: 'auth.refresh_reuse_detected',
        resourceType: 'auth',
        subjectUserId: row.userId,
        ip,
      });
      throw new UnauthorizedException({
        code: 'REFRESH_REUSED',
        message: 'Refresh token reuse detected; session family revoked',
      });
    }
    if (row.user.status !== 'ACTIVE') {
      throw new UnauthorizedException({ code: 'ACCOUNT_INACTIVE', message: 'Account is not active' });
    }

    const newToken = randomBytes(32).toString('hex');
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      // Atomic claim: concurrent refreshes cannot both succeed.
      const claimed = await tx.refreshToken.updateMany({
        where: { id: row.id, revokedAt: null },
        data: { revokedAt: now },
      });
      if (claimed.count === 0) {
        throw new UnauthorizedException({ code: 'REFRESH_REUSED', message: 'Concurrent refresh detected' });
      }
      const child = await tx.refreshToken.create({
        data: {
          userId: row.userId,
          familyId: row.familyId,
          tokenHash: sha256(newToken),
          deviceInfo: row.deviceInfo,
          expiresAt: new Date(Date.now() + REFRESH_TTL_DAYS * 86400_000),
        },
      });
      await tx.refreshToken.update({ where: { id: row.id }, data: { replacedById: child.id } });
    });

    const accessToken = await this.signAccess(row.user.id, row.user.role);
    return {
      accessToken,
      refreshToken: newToken,
      expiresIn: ACCESS_TTL_SECONDS,
      user: toPublicUser(row.user),
    };
  }

  async logout(refreshToken: string, ip?: string) {
    const row = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: sha256(refreshToken) },
    });
    if (row) {
      await this.revokeFamily(row.familyId);
      await this.audit.log({
        actorId: row.userId,
        action: 'auth.logout',
        resourceType: 'auth',
        subjectUserId: row.userId,
        ip,
      });
    }
    return { success: true }; // idempotent: unknown tokens also return success
  }

  async me(userId: string) {
    const user = await this.users.findById(userId);
    if (!user || user.status !== 'ACTIVE') {
      throw new UnauthorizedException({ code: 'ACCOUNT_INACTIVE', message: 'Account not found or inactive' });
    }
    return toPublicUser(user);
  }

  // Raw token issuance + login audit. Used by admin login and OTP login paths.
  async issueLogin(user: UserWithProfile, ip?: string) {
    const tokens = await this.issueTokens(user);
    await this.audit.log({
      actorId: user.id,
      actorRole: user.role,
      action: 'auth.login',
      resourceType: 'auth',
      subjectUserId: user.id,
      ip,
    });
    return { isNewUser: false as const, ...tokens, user: toPublicUser(user) };
  }

  private async issueTokens(user: { id: string; role: Role }) {
    const refreshToken = randomBytes(32).toString('hex');
    await this.prisma.refreshToken.create({
      data: {
        userId: user.id,
        familyId: randomUUID(),
        tokenHash: sha256(refreshToken),
        expiresAt: new Date(Date.now() + REFRESH_TTL_DAYS * 86400_000),
      },
    });
    const accessToken = await this.signAccess(user.id, user.role);
    return { accessToken, refreshToken, expiresIn: ACCESS_TTL_SECONDS };
  }

  private signAccess(userId: string, role: Role): Promise<string> {
    return this.jwt.signAsync({ sub: userId, role, typ: 'access' });
  }

  private verifyOptions() {
    return {
      secret: this.config.getOrThrow<string>('JWT_ACCESS_SECRET'),
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
    };
  }

  private revokeFamily(familyId: string) {
    return this.prisma.refreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
}