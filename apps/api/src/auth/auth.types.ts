import type { Role } from '@prisma/client';

export interface AuthUser {
  id: string;
  role: Role;
}

// Shape of the multer file we consume (declared locally to avoid @types/multer).
export interface UploadedFilePayload {
  buffer: Buffer;
  size: number;
  mimetype: string;
  originalname: string;
}

export interface AuthedRequest {
  headers: Record<string, string | string[] | undefined>;
  ip?: string;
  user?: AuthUser;
  file?: UploadedFilePayload;
}

export interface AccessPayload {
  sub: string;
  role: Role;
  typ: 'access';
}