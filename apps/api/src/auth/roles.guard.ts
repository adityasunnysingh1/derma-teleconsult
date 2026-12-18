import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Role } from '@prisma/client';
import type { AuthedRequest } from './auth.types';
import { ROLES_KEY } from './roles.decorator';

// Applied via @UseGuards on controllers: runs AFTER the global JwtAuthGuard,
// so req.user is already set. No @Roles metadata => authenticated access allowed.
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!roles || roles.length === 0) return true;
    const user = context.switchToHttp().getRequest<AuthedRequest>().user;
    if (!user) {
      throw new UnauthorizedException({ code: 'TOKEN_MISSING', message: 'Authentication required' });
    }
    if (!roles.includes(user.role)) {
      throw new ForbiddenException({ code: 'FORBIDDEN_ROLE', message: 'Insufficient role' });
    }
    return true;
  }
}