import { z } from 'zod';

// z.coerce.boolean() is WRONG for env vars: Boolean('false') === true.
const booleanFromEnv = z.enum(['true', 'false']).transform((v) => v === 'true');

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    DATABASE_URL: z.string().url(),
    DATABASE_URL_UNPOOLED: z.string().url(),
    CORS_ORIGINS: z.string().default(''),
    OTP_DEV_MODE: booleanFromEnv.default('false'),
    JWT_ACCESS_SECRET: z.string().min(32),
    JWT_REFRESH_SECRET: z.string().min(32),
    OTP_PEPPER: z.string().min(32),
    ADMIN_TOTP_ENC_KEY: z.string().regex(/^[0-9a-f]{64}$/, 'must be 64 hex chars (32 bytes)'),
  })
  .refine((env) => !(env.NODE_ENV === 'production' && env.OTP_DEV_MODE), {
    message: 'OTP_DEV_MODE must be false in production',
  });

export type Env = z.infer<typeof envSchema>;

export function validateEnv(raw: Record<string, unknown>): Env {
  const result = envSchema.safeParse(raw);
  if (!result.success) {
    const flat = result.error.flatten();
    throw new Error(
      `Invalid environment configuration: ${JSON.stringify({ fields: flat.fieldErrors, form: flat.formErrors })}`,
    );
  }
  return result.data;
}