import type { Role } from '@prisma/client';

export interface AuthUser {
  id: string;
  role: Role;
}

export interface AuthedRequest {
  headers: Record<string, string | string[] | undefined>;
  ip?: string;
  user?: AuthUser;
}

export interface AccessPayload {
  sub: string;
  role: Role;
  typ: 'access';
}