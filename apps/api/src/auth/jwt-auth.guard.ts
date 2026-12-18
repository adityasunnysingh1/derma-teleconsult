import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { JWT_AUDIENCE, JWT_ISSUER } from './auth.constants';
import type { AccessPayload, AuthedRequest } from './auth.types';
import { IS_PUBLIC_KEY } from './decorators';

// Deny-by-default: every route requires a valid access token unless @Public().
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly reflector: Reflector,
    private readonly config: ConfigService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const req = context.switchToHttp().getRequest<AuthedRequest>();
    const header = req.headers['authorization'];
    const raw = Array.isArray(header) ? header[0] : header;
    const match = typeof raw === 'string' ? /^Bearer (.+)$/i.exec(raw) : null;
    if (!match || !match[1]) {
      throw new UnauthorizedException({ code: 'TOKEN_MISSING', message: 'Bearer token required' });
    }

    let payload: AccessPayload;
    try {
      payload = await this.jwt.verifyAsync<AccessPayload>(match[1], {
        secret: this.config.getOrThrow<string>('JWT_ACCESS_SECRET'),
        issuer: JWT_ISSUER,
        audience: JWT_AUDIENCE,
      });
    } catch {
      throw new UnauthorizedException({ code: 'TOKEN_INVALID', message: 'Token invalid or expired' });
    }
    if (payload.typ !== 'access' || typeof payload.sub !== 'string') {
      throw new UnauthorizedException({ code: 'TOKEN_INVALID', message: 'Wrong token type' });
    }
    req.user = { id: payload.sub, role: payload.role };
    return true;
  }
}