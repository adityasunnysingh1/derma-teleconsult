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

// ---------- P1a: doctor onboarding + admin ----------

export const verificationStatusSchema = z.enum(['PENDING', 'UNDER_REVIEW', 'APPROVED', 'REJECTED']);
export type VerificationStatusValue = z.infer<typeof verificationStatusSchema>;

export const doctorDocumentSchema = z.object({
  kind: z.enum(['REGISTRATION_CERTIFICATE', 'DEGREE', 'ID_PROOF', 'OTHER']),
  fileName: z.string().trim().min(1).max(255),
  mimeType: z.enum(['image/jpeg', 'image/png', 'application/pdf']),
  sizeBytes: z.number().int().min(1).max(10 * 1024 * 1024),
});

export const doctorRegisterSchema = z.object({
  registrationToken: z.string().min(10),
  name: z.string().trim().min(2).max(100),
  qualifications: z.string().trim().min(2).max(200),
  specialization: z.string().trim().min(2).max(200),
  experienceYears: z.number().int().min(0).max(60),
  languages: z.array(z.string().trim().min(2).max(10)).min(1).max(10),
  registrationNumber: z.string().trim().min(3).max(50),
  registrationCouncil: z.string().trim().min(2).max(120),
  bio: z.string().trim().max(2000).optional(),
  documents: z.array(doctorDocumentSchema).min(1).max(10),
});
export type DoctorRegisterInput = z.infer<typeof doctorRegisterSchema>;

export const acceptingSchema = z.object({ accepting: z.boolean() });
export type AcceptingInput = z.infer<typeof acceptingSchema>;

export const adminLoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(10).max(128),
  totpCode: z.string().regex(/^\d{6}$/).optional(),
});
export type AdminLoginInput = z.infer<typeof adminLoginSchema>;

export const totpCodeSchema = z.object({ code: z.string().regex(/^\d{6}$/) });
export type TotpCodeInput = z.infer<typeof totpCodeSchema>;

export const rejectDoctorSchema = z.object({ note: z.string().trim().min(5).max(1000) });
export type RejectDoctorInput = z.infer<typeof rejectDoctorSchema>;

export const adminDoctorListQuerySchema = z.object({
  status: verificationStatusSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});
export type AdminDoctorListQuery = z.infer<typeof adminDoctorListQuerySchema>;

// ---------- P1b: availability + fees + slots + hold ----------

export const consultationModeSchema = z.enum(['CHAT', 'VIDEO', 'FOLLOW_UP']);
export type ConsultationModeValue = z.infer<typeof consultationModeSchema>;

export const dateStrSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'date must be YYYY-MM-DD');

const startMinuteSchema = z.number().int().min(0).max(1439);
const endMinuteSchema = z.number().int().min(1).max(1440);

export const breakSchema = z
  .object({ startMinute: startMinuteSchema, endMinute: endMinuteSchema })
  .refine((b) => b.endMinute > b.startMinute, 'break end must be after start');

export const availabilityRuleSchema = z
  .object({
    dayOfWeek: z.number().int().min(0).max(6),
    startMinute: startMinuteSchema,
    endMinute: endMinuteSchema,
    slotMinutes: z.number().int().min(5).max(120).default(30),
    breaks: z.array(breakSchema).max(10).default([]),
  })
  .refine((r) => r.endMinute > r.startMinute, 'end must be after start')
  .refine(
    (r) => r.breaks.every((b) => b.startMinute >= r.startMinute && b.endMinute <= r.endMinute),
    'breaks must lie within the rule window',
  );
export type AvailabilityRuleInput = z.infer<typeof availabilityRuleSchema>;

export const availabilityExceptionSchema = z
  .object({
    date: dateStrSchema,
    kind: z.enum(['HOLIDAY', 'CUSTOM_HOURS']),
    windows: z
      .array(
        z
          .object({ startMinute: startMinuteSchema, endMinute: endMinuteSchema })
          .refine((w) => w.endMinute > w.startMinute, 'window end must be after start'),
      )
      .max(10)
      .optional(),
    note: z.string().trim().max(200).optional(),
  })
  .refine(
    (e) => e.kind !== 'CUSTOM_HOURS' || (e.windows !== undefined && e.windows.length > 0),
    'CUSTOM_HOURS requires at least one window',
  );
export type AvailabilityExceptionInput = z.infer<typeof availabilityExceptionSchema>;

export const feeItemSchema = z.object({
  mode: consultationModeSchema,
  amountPaise: z.number().int().min(0).max(10_000_000),
});
export const feesSchema = z.object({ fees: z.array(feeItemSchema).min(1).max(3) });
export type FeesInput = z.infer<typeof feesSchema>;

export const slotsQuerySchema = z.object({
  date: dateStrSchema.optional(),
  from: dateStrSchema.optional(),
  to: dateStrSchema.optional(),
});
export type SlotsQuery = z.infer<typeof slotsQuerySchema>;

export const catalogQuerySchema = z.object({ mode: consultationModeSchema.optional() });
export type CatalogQuery = z.infer<typeof catalogQuerySchema>;

export const holdSchema = z.object({
  doctorId: z.string().uuid(),
  startsAt: z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'startsAt must be an ISO timestamp'),
  consultationType: consultationModeSchema,
});
export type HoldInput = z.infer<typeof holdSchema>;