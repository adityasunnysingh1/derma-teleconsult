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
    // FR-01/02 OTP transport (MSG91). Optional here so non-prod boots unchanged;
    // defaults live in selectOtpSender. Production enforcement is a separate refine.
    MSG91_AUTH_KEY: z.string().min(8).optional(),
    MSG91_TEMPLATE_ID: z.string().min(4).optional(),
    MSG91_OTP_VAR: z.string().min(1).max(32).optional(),
    MSG91_BASE_URL: z.string().url().optional(),
    ADMIN_TOTP_ENC_KEY: z.string().regex(/^[0-9a-f]{64}$/, 'must be 64 hex chars (32 bytes)'),
    STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
    STORAGE_LOCAL_DIR: z.string().min(1).default('.data/uploads'),
    S3_BUCKET: z.string().optional(),
    S3_REGION: z.string().default('auto'),
    S3_ENDPOINT: z.string().optional(),
    S3_ACCESS_KEY_ID: z.string().optional(),
    S3_SECRET_ACCESS_KEY: z.string().optional(),
    S3_FORCE_PATH_STYLE: booleanFromEnv.default('false'),
    // P4 payment provider: razorpay when all three present, else in-memory stub (dev/CI).
    RAZORPAY_KEY_ID: z.string().optional(),
    RAZORPAY_KEY_SECRET: z.string().optional(),
    RAZORPAY_WEBHOOK_SECRET: z.string().optional(),
    PAYMENT_WEBHOOK_SECRET: z.string().min(16).default('insecure-dev-stub-webhook-secret-change-me'),
    PAYMENT_CURRENCY: z.string().length(3).default('INR'),
  })
  .refine((env) => !(env.NODE_ENV === 'production' && env.OTP_DEV_MODE), {
    message: 'OTP_DEV_MODE must be false in production',
  })
  .refine(
    (env) =>
      env.STORAGE_DRIVER !== 's3' ||
      Boolean(env.S3_BUCKET && env.S3_ACCESS_KEY_ID && env.S3_SECRET_ACCESS_KEY),
    { message: 'STORAGE_DRIVER=s3 requires S3_BUCKET, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY' },
  )
  // BR-04 safety: never run money flows in production on the insecure stub.
  .refine(
    (env) =>
      env.NODE_ENV !== 'production' ||
      Boolean(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET && env.RAZORPAY_WEBHOOK_SECRET),
    { message: 'production requires a real payment provider (RAZORPAY_KEY_ID/SECRET/WEBHOOK_SECRET)' },
  )
  // FR-01/02: never boot production unable to deliver login OTPs.
  .refine(
    (env) => env.NODE_ENV !== 'production' || Boolean(env.MSG91_AUTH_KEY && env.MSG91_TEMPLATE_ID),
    { message: 'production requires a real SMS provider (MSG91_AUTH_KEY/MSG91_TEMPLATE_ID)' },
  );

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