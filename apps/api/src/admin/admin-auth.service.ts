import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuditService } from '../audit/audit.service';
import { hashPassword, verifyPassword } from '../auth/admin-password';
import { AuthService } from '../auth/auth.service';
import { generateTotpSecret, otpauthUri, totpVerify } from '../auth/totp';
import { decryptAesGcm, encryptAesGcm } from '../common/crypto';
import { PrismaService } from '../prisma/prisma.service';

function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  return `${(local ?? '').slice(0, 1)}***@${domain ?? ''}`;
}

@Injectable()
export class AdminAuthService {
  // Constant-work factor: verify against a dummy hash when the user does not exist,
  // so response timing does not reveal whether an admin email exists.
  private readonly dummyHash = hashPassword('derma-timing-equalizer-dummy');

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
    private readonly auth: AuthService,
  ) {}

  private encKey(): string {
    return this.config.getOrThrow<string>('ADMIN_TOTP_ENC_KEY');
  }

  async login(email: string, password: string, totpCode?: string, ip?: string) {
    const user = await this.prisma.user.findFirst({
      where: { email, role: 'ADMIN' },
      include: { adminCredential: true, patientProfile: true },
    });
    const stored = user?.adminCredential?.passwordHash ?? this.dummyHash;
    const passwordOk = verifyPassword(password, stored);
    if (!user || !user.adminCredential || !passwordOk || user.status !== 'ACTIVE') {
      await this.audit.log({
        action: 'admin.login_failed',
        resourceType: 'auth',
        ip,
        metadata: { email: maskEmail(email) },
      });
      throw new UnauthorizedException({ code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' });
    }

    const cred = user.adminCredential;
    if (cred.totpEnabled) {
      if (!totpCode) {
        throw new UnauthorizedException({ code: 'MFA_REQUIRED', message: 'TOTP code required' });
      }
      const secret = decryptAesGcm(cred.totpSecretEnc!, this.encKey());
      if (!totpVerify(secret, totpCode)) {
        await this.audit.log({
          actorId: user.id,
          actorRole: 'ADMIN',
          action: 'admin.mfa_failed',
          resourceType: 'auth',
          subjectUserId: user.id,
          ip,
        });
        throw new UnauthorizedException({ code: 'MFA_INVALID', message: 'Invalid TOTP code' });
      }
    }

    const result = await this.auth.issueLogin(user, ip);
    await this.audit.log({
      actorId: user.id,
      actorRole: 'ADMIN',
      action: 'admin.login',
      resourceType: 'auth',
      subjectUserId: user.id,
      ip,
    });
    return result;
  }

  async totpSetup(userId: string) {
    const cred = await this.prisma.adminCredential.findUnique({ where: { userId } });
    if (!cred) throw new NotFoundException({ code: 'NO_ADMIN_CREDENTIAL', message: 'Admin credential not found' });
    if (cred.totpEnabled) {
      throw new ConflictException({ code: 'MFA_ALREADY_ENABLED', message: 'MFA is already enabled' });
    }
    const secret = generateTotpSecret();
    await this.prisma.adminCredential.update({
      where: { userId },
      data: { totpSecretEnc: encryptAesGcm(secret, this.encKey()), totpEnabled: false },
    });
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    // Secret is returned exactly once: scan the QR into Google Authenticator/Authy.
    return { secret, otpauthUri: otpauthUri(user.email ?? userId, secret) };
  }

  async totpConfirm(userId: string, code: string, ip?: string) {
    const cred = await this.prisma.adminCredential.findUnique({ where: { userId } });
    if (!cred) throw new NotFoundException({ code: 'NO_ADMIN_CREDENTIAL', message: 'Admin credential not found' });
    if (cred.totpEnabled) {
      throw new ConflictException({ code: 'MFA_ALREADY_ENABLED', message: 'MFA is already enabled' });
    }
    if (!cred.totpSecretEnc) {
      throw new BadRequestException({ code: 'NO_PENDING_MFA', message: 'Call totp/setup first' });
    }
    const secret = decryptAesGcm(cred.totpSecretEnc, this.encKey());
    if (!totpVerify(secret, code)) {
      throw new UnauthorizedException({ code: 'MFA_INVALID', message: 'Invalid TOTP code' });
    }
    await this.prisma.adminCredential.update({ where: { userId }, data: { totpEnabled: true } });
    await this.audit.log({
      actorId: userId,
      actorRole: 'ADMIN',
      action: 'admin.mfa_enabled',
      resourceType: 'auth',
      subjectUserId: userId,
      ip,
    });
    return { enabled: true };
  }
}