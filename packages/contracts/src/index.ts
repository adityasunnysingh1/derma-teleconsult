import { z } from 'zod';

export const PHONE_REGEX = /^\+91[6-9]\d{9}$/;
export const phoneSchema = z
  .string()
  .regex(PHONE_REGEX, 'phone must be a valid Indian mobile in E.164 format, e.g. +919876543210');

export const OTP_LIMITS = {
  TTL_SECONDS: 300,
  MAX_ATTEMPTS: 5,
  RESEND_COOLDOWN_SECONDS: 30,
  HOURLY_CAP: 5,
  DEV_CODE: '000000',
} as const;

export const otpRequestSchema = z.object({ phone: phoneSchema });
export const otpVerifySchema = z.object({
  phone: phoneSchema,
  code: z.string().regex(/^\d{6}$/, 'code must be 6 digits'),
});

export const genderSchema = z.enum(['MALE', 'FEMALE', 'OTHER']);
export const languageSchema = z.enum(['en', 'hi']);

export const registerProfileSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().email().optional(),
  dob: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'dob must be YYYY-MM-DD')
    .refine((v) => {
      const d = new Date(`${v}T00:00:00.000Z`);
      const t = d.getTime();
      return !Number.isNaN(t) && t <= Date.now() && d.getUTCFullYear() >= 1900;
    }, 'dob must be a valid past date (year >= 1900)'),
  gender: genderSchema,
  preferredLanguage: languageSchema.default('en'),
});

export const registerSchema = registerProfileSchema.extend({
  registrationToken: z.string().min(10),
});
export const refreshSchema = z.object({ refreshToken: z.string().min(32) });
export const logoutSchema = refreshSchema;

export type OtpRequestInput = z.infer<typeof otpRequestSchema>;
export type OtpVerifyInput = z.infer<typeof otpVerifySchema>;
export type RegisterProfileInput = z.infer<typeof registerProfileSchema>;
export type RegisterInput = z.infer<typeof registerSchema>;
export type RefreshInput = z.infer<typeof refreshSchema>;

export type UserRole = 'PATIENT' | 'DOCTOR' | 'ADMIN' | 'SUPPORT';

export interface PublicUser {
  id: string;
  phone: string;
  email: string | null;
  role: UserRole;
  name: string | null;
  dob: string | null;
  gender: 'MALE' | 'FEMALE' | 'OTHER' | null;
  preferredLanguage: string | null;
}