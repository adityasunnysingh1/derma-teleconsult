import { z } from 'zod';

// ---------- primitives ----------
export const PHONE_REGEX = /^\+91[6-9]\d{9}$/;
export const phoneSchema = z
  .string()
  .regex(PHONE_REGEX, 'phone must be a valid Indian mobile in E.164 format, e.g. +919876543210');

export const dateStrSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'date must be YYYY-MM-DD');
export const dobSchema = dateStrSchema.refine((v) => {
  const d = new Date(`${v}T00:00:00.000Z`);
  const t = d.getTime();
  return !Number.isNaN(t) && t <= Date.now() && d.getUTCFullYear() >= 1900;
}, 'dob must be a valid past date (year >= 1900)');

export const genderSchema = z.enum(['MALE', 'FEMALE', 'OTHER']);
export const languageSchema = z.enum(['en', 'hi']);

export const OTP_LIMITS = {
  TTL_SECONDS: 300,
  MAX_ATTEMPTS: 5,
  RESEND_COOLDOWN_SECONDS: 30,
  HOURLY_CAP: 5,
  DEV_CODE: '000000',
} as const;

// ---------- P0b: auth ----------
export const otpRequestSchema = z.object({ phone: phoneSchema });
export const otpVerifySchema = z.object({
  phone: phoneSchema,
  code: z.string().regex(/^\d{6}$/, 'code must be 6 digits'),
});
export const registerProfileSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().email().optional(),
  dob: dobSchema,
  gender: genderSchema,
  preferredLanguage: languageSchema.default('en'),
});
export const registerSchema = registerProfileSchema.extend({ registrationToken: z.string().min(10) });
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

// ---------- P2a: patient intake (FR-03/04/05/07) ----------
export const skinConcernSchema = z.enum([
  'ACNE',
  'PIGMENTATION',
  'RASH',
  'ITCHING',
  'ECZEMA',
  'PSORIASIS',
  'FUNGAL_INFECTION',
  'HAIR_LOSS',
  'DANDRUFF',
  'NAIL_PROBLEMS',
  'MOLE_SPOT',
  'OTHER',
]);
export type SkinConcernValue = z.infer<typeof skinConcernSchema>;

export const QUESTIONNAIRE_VERSION = 1;
export const INTAKE_DISCLAIMER =
  'This intake is not a diagnosis. A licensed dermatologist will review your information. For emergencies, seek in-person care immediately.';

export interface Question {
  key: string;
  label: string;
  type: 'int' | 'bool' | 'enum' | 'text';
  required: boolean;
  min?: number;
  max?: number;
  options?: string[];
  maxLength?: number;
}

// Core questions required by FR-05 for every concern.
export const CORE_QUESTIONS: Question[] = [
  { key: 'durationDays', label: 'How many days have you had this problem?', type: 'int', required: true, min: 0, max: 36500 },
  { key: 'severity', label: 'How severe is it (0 = none, 10 = worst)?', type: 'int', required: true, min: 0, max: 10 },
  { key: 'itching', label: 'Is there itching?', type: 'bool', required: true },
  { key: 'pain', label: 'Is there pain?', type: 'bool', required: true },
  { key: 'worsening', label: 'Is it getting worse?', type: 'bool', required: true },
  { key: 'previousTreatment', label: 'Have you taken any treatment for this before?', type: 'bool', required: true },
  { key: 'previousTreatmentDetails', label: 'Details of previous treatment', type: 'text', required: false, maxLength: 1000 },
  { key: 'currentMedications', label: 'Medicines you are currently taking', type: 'text', required: false, maxLength: 1000 },
  { key: 'knownAllergies', label: 'Known allergies (medicine/food/other)', type: 'text', required: false, maxLength: 1000 },
];

// Concern-specific additions. Keys shared across concerns are de-duplicated.
export const CONCERN_QUESTIONS: Record<SkinConcernValue, Question[]> = {
  ACNE: [
    { key: 'acneLocation', label: 'Where are the breakouts?', type: 'enum', required: true, options: ['FACE', 'CHEST', 'BACK', 'OTHER'] },
    { key: 'oilySkin', label: 'Is your skin usually oily?', type: 'bool', required: true },
  ],
  PIGMENTATION: [
    { key: 'sunExposure', label: 'Typical sun exposure', type: 'enum', required: true, options: ['LOW', 'MODERATE', 'HIGH'] },
    { key: 'spreading', label: 'Is the affected area spreading?', type: 'bool', required: true },
  ],
  RASH: [
    { key: 'fever', label: 'Do you have fever with the rash?', type: 'bool', required: true },
    { key: 'spreading', label: 'Is the affected area spreading?', type: 'bool', required: true },
  ],
  ITCHING: [
    { key: 'worseAtNight', label: 'Is itching worse at night?', type: 'bool', required: true },
    { key: 'affectsSleep', label: 'Does it disturb your sleep?', type: 'bool', required: true },
  ],
  ECZEMA: [
    { key: 'familyHistory', label: 'Any family history of eczema/asthma/allergy?', type: 'bool', required: true },
    { key: 'flareTriggers', label: 'Known triggers (soap, weather, stress...)', type: 'text', required: false, maxLength: 500 },
  ],
  PSORIASIS: [
    { key: 'scaling', label: 'Is there thick scaling?', type: 'bool', required: true },
    { key: 'jointPain', label: 'Do you have joint pain or stiffness?', type: 'bool', required: true },
  ],
  FUNGAL_INFECTION: [
    { key: 'spreading', label: 'Is the affected area spreading?', type: 'bool', required: true },
    { key: 'moistureExposure', label: 'Frequent sweating / damp clothing?', type: 'bool', required: true },
    { key: 'fever', label: 'Do you have fever?', type: 'bool', required: true },
  ],
  HAIR_LOSS: [
    { key: 'hairLossPattern', label: 'Pattern of hair loss', type: 'enum', required: true, options: ['PATCHY', 'DIFFUSE', 'RECEDING', 'OTHER'] },
    { key: 'recentIllness', label: 'Major illness/surgery/stress in last 3 months?', type: 'bool', required: true },
  ],
  DANDRUFF: [
    { key: 'flaking', label: 'Visible flaking on scalp/shoulders?', type: 'bool', required: true },
    { key: 'redness', label: 'Is the scalp red or inflamed?', type: 'bool', required: true },
  ],
  NAIL_PROBLEMS: [
    { key: 'discoloration', label: 'Any nail colour change?', type: 'bool', required: true },
    { key: 'painfulNails', label: 'Are the nails painful?', type: 'bool', required: true },
  ],
  MOLE_SPOT: [
    { key: 'changing', label: 'Has the mole changed in size/shape/colour?', type: 'bool', required: true },
    { key: 'bleeding', label: 'Has it bled or oozed?', type: 'bool', required: true },
  ],
  OTHER: [],
};

export function buildQuestionnaire(concerns: SkinConcernValue[]): Question[] {
  const map = new Map<string, Question>();
  for (const q of CORE_QUESTIONS) map.set(q.key, q);
  for (const c of concerns) {
    for (const q of CONCERN_QUESTIONS[c] ?? []) {
      if (!map.has(q.key)) map.set(q.key, q);
    }
  }
  return [...map.values()];
}

// Single source of truth for answer validation: API and clients use the same schema.
export function answersSchemaFor(questions: Question[]): z.ZodTypeAny {
  const shape: Record<string, z.ZodTypeAny> = {};
  for (const q of questions) {
    let s: z.ZodTypeAny;
    if (q.type === 'int') s = z.number().int().min(q.min ?? 0).max(q.max ?? 100);
    else if (q.type === 'bool') s = z.boolean();
    else if (q.type === 'enum') s = z.enum((q.options ?? ['UNKNOWN']) as [string, ...string[]]);
    else s = z.string().trim().max(q.maxLength ?? 1000);
    shape[q.key] = q.required ? s : s.optional();
  }
  return z.object(shape).strict();
}

export const patientProfileUpdateSchema = z
  .object({
    name: z.string().trim().min(2).max(100).optional(),
    email: z.string().email().optional(),
    dob: dobSchema.optional(),
    gender: genderSchema.optional(),
    preferredLanguage: languageSchema.optional(),
    allergies: z.array(z.string().trim().min(1).max(100)).max(50).optional(),
    medications: z.array(z.string().trim().min(1).max(100)).max(50).optional(),
    dermatologicalHistory: z.string().trim().max(4000).optional(),
    medicalHistory: z.string().trim().max(4000).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'at least one field is required');
export type PatientProfileUpdateInput = z.infer<typeof patientProfileUpdateSchema>;

export const assessmentCreateSchema = z.object({
  concerns: z.array(skinConcernSchema).min(1).max(6),
  otherConcern: z.string().trim().min(2).max(200).optional(),
  answers: z.record(z.unknown()),
});
export type AssessmentCreateInput = z.infer<typeof assessmentCreateSchema>;

export const assessmentUpdateSchema = z
  .object({
    concerns: z.array(skinConcernSchema).min(1).max(6).optional(),
    otherConcern: z.string().trim().min(2).max(200).optional(),
    answers: z.record(z.unknown()).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'at least one field is required');
export type AssessmentUpdateInput = z.infer<typeof assessmentUpdateSchema>;

export const assessmentListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});
export type AssessmentListQuery = z.infer<typeof assessmentListQuerySchema>;

// FR-07 image guidance (served by the API so all clients show identical instructions).
export const IMAGE_GUIDELINES = {
  version: 1,
  tips: [
    'Use bright, even daylight; avoid direct flash and harsh shadows.',
    'Do not apply filters, beauty modes or editing to the photos.',
    'Clean the camera lens and hold the phone steady until the image is sharp.',
    'Capture the whole affected area plus one close-up in focus.',
    'Include a front view and a side view where relevant.',
    'Remove makeup, creams or ointments from the area before photographing.',
    'Keep clothing, jewellery and hair away from the affected skin.',
  ],
  avoid: [
    'Blurry, dark or over-exposed images',
    'Screenshots of other photos',
    'Images with filters or watermarks',
  ],
  privacy: 'Photos are stored encrypted and are visible only to you and the dermatologist treating you.',
} as const;
// ---------- P2b: skin image pipeline (FR-06, NFR-13) ----------
export const IMAGE_LIMITS = {
  MIN_BYTES: 1024,
  MAX_BYTES: 10 * 1024 * 1024,
  MIN_EDGE: 200,
  MAX_EDGE: 8000,
  OUTPUT_MAX_EDGE: 2560,
  THUMB_MAX_EDGE: 320,
  MAX_INPUT_PIXELS: 40_000_000,
  MAX_PER_ASSESSMENT: 12,
} as const;

export const skinImageKindSchema = z.enum(['FRONT', 'SIDE', 'CLOSE_UP', 'OTHER']);
export type SkinImageKindValue = z.infer<typeof skinImageKindSchema>;

export const imageUploadSchema = z.object({ kind: skinImageKindSchema });
export type ImageUploadInput = z.infer<typeof imageUploadSchema>;

export const imageVariantSchema = z.object({
  variant: z.enum(['original', 'thumbnail']).optional().default('original'),
}).transform((obj) => obj.variant);
export type ImageVariantValue = z.infer<typeof imageVariantSchema>;
// ---------- P4: booking + payment (FR-11/12/13/14/15, BR-04/BR-05) ----------
// FR-14 methods. FR-15 states are the server-authoritative payment lifecycle.
export const paymentMethodSchema = z.enum(['UPI', 'CARD', 'NETBANKING', 'WALLET', 'OTHER']);
export type PaymentMethodValue = z.infer<typeof paymentMethodSchema>;

export const paymentStatusSchema = z.enum(['PENDING', 'SUCCESSFUL', 'FAILED', 'REFUNDED', 'PARTIALLY_REFUNDED']);
export type PaymentStatusValue = z.infer<typeof paymentStatusSchema>;

// Amount is NEVER accepted from the client — it is priced server-side from DoctorFee (BR-04/NFR-06).
export const createPaymentOrderSchema = z.object({
  method: paymentMethodSchema.optional(),
  assessmentId: z.string().uuid().optional(), // optional FR-06 intake<->consultation link
});
export type CreatePaymentOrderInput = z.infer<typeof createPaymentOrderSchema>;

export const refundPaymentSchema = z.object({
  amountPaise: z.number().int().min(1).max(10_000_000).optional(), // omit = full remaining
  reason: z.string().trim().min(3).max(500).optional(),
});
export type RefundPaymentInput = z.infer<typeof refundPaymentSchema>;

// FR-13/FR-30 template ids. Kept in contracts so clients render consistent copy.
export const NOTIFICATION_TEMPLATES = {
  BOOKING_CONFIRMED_PATIENT: 'booking.confirmed.patient',
  BOOKING_CONFIRMED_DOCTOR: 'booking.confirmed.doctor',
  PAYMENT_FAILED_PATIENT: 'payment.failed.patient',
  PAYMENT_REFUNDED_PATIENT: 'payment.refunded.patient',
} as const;

export const PAYMENT_LIMITS = {
  MIN_Paise: 0,            // free follow-ups allowed
  MAX_Paise: 10_000_000,   // 1 lakh rupees ceiling
  DEFAULT_CURRENCY: 'INR',
} as const;
// ---------- P5a: consultation lifecycle + prescription (FR-18/19/21/22/23, BR-03/BR-08) ----------
export const prescriptionMedicineSchema = z.object({
  name: z.string().trim().min(1).max(200),
  dosage: z.string().trim().min(1).max(100),
  frequency: z.string().trim().min(1).max(100),
  duration: z.string().trim().max(100).optional(),
  instructions: z.string().trim().max(1000).optional(),
});
export const createPrescriptionSchema = z.object({
  medicines: z.array(prescriptionMedicineSchema).min(1).max(30),
  assessmentSummary: z.string().trim().max(2000).optional(),
  instructions: z.string().trim().max(2000).optional(),
  followUpNote: z.string().trim().max(1000).optional(),
  followUpAt: z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'followUpAt must be an ISO timestamp').optional(),
});
export type CreatePrescriptionInput = z.infer<typeof createPrescriptionSchema>;

export const recordAssessmentSchema = z
  .object({
    assessmentText: z.string().trim().max(4000).optional(),
    diagnosis: z.string().trim().max(500).optional(),
    severity: z.number().int().min(0).max(10).optional(),
    treatmentRecommendation: z.string().trim().max(2000).optional(),
    advice: z.string().trim().max(2000).optional(),
    recommendInPerson: z.boolean().optional(),
    inPersonReason: z.string().trim().max(1000).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'at least one field is required');
export type RecordAssessmentInput = z.infer<typeof recordAssessmentSchema>;

export const cancelSchema = z.object({ reason: z.string().trim().max(500).optional() });
export type CancelInput = z.infer<typeof cancelSchema>;

export const CONSULTATION_TEMPLATES = {
  CONSULTATION_ACCEPTED_PATIENT: 'consultation.accepted.patient',
  CONSULTATION_STARTED_PATIENT: 'consultation.started.patient',
  CONSULTATION_COMPLETED_PATIENT: 'consultation.completed.patient',
  CONSULTATION_CANCELLED_PATIENT: 'consultation.cancelled.patient',
  CONSULTATION_CANCELLED_DOCTOR: 'consultation.cancelled.doctor',
  PRESCRIPTION_READY_PATIENT: 'prescription.ready.patient',
  IN_PERSON_RECOMMENDED_PATIENT: 'consultation.inperson.patient',
} as const;
// ---------- P5b: consultation chat + history (FR-16/20/26) ----------
export const CHAT_LIMITS = { MAX_BYTES: 10 * 1024 * 1024, MAX_TEXT: 4000 } as const;

export const chatTextSchema = z.object({ text: z.string().trim().min(1).max(4000) });
export type ChatTextInput = z.infer<typeof chatTextSchema>;

export const chatListQuerySchema = z.object({
  after: z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'after must be an ISO timestamp').optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type ChatListQuery = z.infer<typeof chatListQuerySchema>;

export const requestImagesSchema = z.object({ note: z.string().trim().max(500).optional() });
export type RequestImagesInput = z.infer<typeof requestImagesSchema>;

export const historyQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});
export type HistoryQuery = z.infer<typeof historyQuerySchema>;

export const CHAT_TEMPLATES = {
  MESSAGE_PATIENT: 'chat.message.patient',
  MESSAGE_DOCTOR: 'chat.message.doctor',
  IMAGES_REQUESTED_PATIENT: 'chat.images_requested.patient',
} as const;
// ---------- P6: doctor discovery + self-service profile (FR-08/09/10 ----------
export const doctorGenderSchema = z.enum(['MALE', 'FEMALE', 'OTHER']);
export type DoctorGenderValue = z.infer<typeof doctorGenderSchema>;
export const discoverySortSchema = z.enum(['experience', 'name', 'newest', 'rating']);
export type DiscoverySortValue = z.infer<typeof discoverySortSchema>;
export const discoveryQuerySchema = z.object({
  q: z.string().trim().min(1).max(200).optional(),
  specialization: z.string().trim().min(1).max(200).optional(),
  language: z.string().trim().min(1).max(40).optional(),
  gender: doctorGenderSchema.optional(),
  experienceMin: z.coerce.number().int().min(0).max(80).optional(),
  mode: consultationModeSchema.optional(),
  maxFeePaise: z.coerce.number().int().min(0).max(10_000_000).optional(),
  isAccepting: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
  sort: discoverySortSchema.default('experience'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});
export type DiscoveryQuery = z.infer<typeof discoveryQuerySchema>;
export const doctorProfileEditSchema = z
  .object({
    bio: z.string().trim().max(2000).optional(),
    languages: z.array(z.string().trim().min(1).max(40)).max(10).optional(),
    gender: doctorGenderSchema.optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'at least one field is required');
export type DoctorProfileEditInput = z.infer<typeof doctorProfileEditSchema>;
export const DISCOVERY_LIMITS = { MAX_PAGE_SIZE: 50, DEFAULT_PAGE_SIZE: 20 } as const;
// ---------- P7a: consultation reviews + doctor rating aggregate (FR-27/28/29) ----------
export const REVIEW_LIMITS = { MIN_RATING: 1, MAX_RATING: 5, MAX_COMMENT: 1000 } as const;

export const createReviewSchema = z.object({
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().max(1000).optional(),
});
export type CreateReviewInput = z.infer<typeof createReviewSchema>;

export const reviewListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});
export type ReviewListQuery = z.infer<typeof reviewListQuerySchema>;

export const REVIEW_TEMPLATES = {
  REVIEW_RECEIVED_DOCTOR: 'review.received.doctor',
} as const;
// ---------- P8: follow-up booking + consultation reminders (FR-24/25) ----------
// FOLLOW_UP already exists in ConsultationMode, so a follow-up is priced from its own
// DoctorFee row by the existing reserve() path - no new pricing logic, no enum change.
export const bookFollowUpSchema = z.object({
  startsAt: z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'startsAt must be an ISO timestamp'),
});
export type BookFollowUpInput = z.infer<typeof bookFollowUpSchema>;

export const followUpListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});
export type FollowUpListQuery = z.infer<typeof followUpListQuerySchema>;

export const REMINDER_WINDOW_HOURS = 24;
export const REMINDER_BATCH_MAX = 200;

export const FOLLOW_UP_TEMPLATES = {
  BOOKED_DOCTOR: 'followup.booked.doctor',
  REMINDER_PATIENT: 'consultation.reminder.patient',
  REMINDER_DOCTOR: 'consultation.reminder.doctor',
  FOLLOW_UP_REMINDER_PATIENT: 'followup.reminder.patient',
  FOLLOW_UP_REMINDER_DOCTOR: 'followup.reminder.doctor',
} as const;
// ---------- P10: admin analytics (FR-36/37). Aggregates ONLY - never clinical content (BR-07). ----------
export const analyticsQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(366).default(30),
});
export type AnalyticsQuery = z.infer<typeof analyticsQuerySchema>;

export const ANALYTICS_LIMITS = { DEFAULT_DAYS: 30, MAX_DAYS: 366 } as const;
// ---------- P12: in-app notification inbox (FR-30/31). Reads the persisted Notification rows. ----------
export const notificationListQuerySchema = z.object({
  unreadOnly: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});
export type NotificationListQuery = z.infer<typeof notificationListQuerySchema>;
// ---------- P13: admin analytics depth (FR-36/37 deferred slice). Aggregates ONLY - never clinical content (BR-07). ----------
export const analyticsTrendQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(366).default(30),
  bucket: z.enum(['day', 'week']).default('day'),
});
export type AnalyticsTrendQuery = z.infer<typeof analyticsTrendQuerySchema>;

export const topDoctorsQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(366).default(30),
  limit: z.coerce.number().int().min(1).max(50).default(10),
  sortBy: z.enum(['consultations', 'rating', 'revenue']).default('consultations'),
});
export type TopDoctorsQuery = z.infer<typeof topDoctorsQuerySchema>;
// ---------- P13: doctor case queue ----------
export const doctorQueueScopeSchema = z.enum(['all', 'today', 'upcoming', 'active']);
export type DoctorQueueScopeValue = z.infer<typeof doctorQueueScopeSchema>;

export const doctorQueueQuerySchema = z.object({
  scope: doctorQueueScopeSchema.default('all'),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type DoctorQueueQuery = z.infer<typeof doctorQueueQuerySchema>;

export const doctorQueueActionSchema = z.enum([
  'OPEN_CASE',
  'ACCEPT_CASE',
  'SCHEDULE_CASE',
  'START_CONSULTATION',
  'VIEW_SCHEDULE',
]);
export type DoctorQueueActionValue = z.infer<typeof doctorQueueActionSchema>;

export const doctorQueueItemSchema = z.object({
  appointmentId: z.string().uuid(),
  consultationId: z.string().uuid().nullable(),
  patientId: z.string().uuid(),
  patientName: z.string().nullable(),
  patientPhone: z.string(),
  consultationType: consultationModeSchema,
  status: z.enum([
    'HELD',
    'BOOKED',
    'ACCEPTED',
    'SCHEDULED',
    'IN_PROGRESS',
    'COMPLETED',
    'CANCELLED',
    'NO_SHOW',
    'EXPIRED',
  ]),
  startsAt: z.string(),
  endsAt: z.string(),
  holdExpiresAt: z.string().nullable(),
  appointmentCode: z.string().nullable(),
  assessmentId: z.string().uuid().nullable(),
  intakeSubmitted: z.boolean(),
  imageCount: z.number().int().min(0),
  messageCount: z.number().int().min(0),
  lastMessageAt: z.string().nullable(),
  isToday: z.boolean(),
  isActive: z.boolean(),
  action: doctorQueueActionSchema,
});
export type DoctorQueueItem = z.infer<typeof doctorQueueItemSchema>;

export const doctorQueueResponseSchema = z.object({
  items: z.array(doctorQueueItemSchema),
  total: z.number().int().min(0),
  scope: doctorQueueScopeSchema,
  now: z.string(),
});
export type DoctorQueueResponse = z.infer<typeof doctorQueueResponseSchema>;

export const reportKindSchema = z.enum(['ADMIN_ANALYTICS']);
export const reportStatusSchema = z.enum(['PENDING', 'RUNNING', 'COMPLETED', 'FAILED']);

export const createReportSchema = z.object({
  kind: reportKindSchema,
  fromDate: z.coerce.date(),
  toDate: z.coerce.date(),
  params: z.record(z.string(), z.unknown()).optional()
}).strict().refine((value) => value.fromDate <= value.toDate, { message: 'fromDate must be <= toDate' });

export const reportListQuerySchema = z.object({
  kind: reportKindSchema.optional(),
  status: reportStatusSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20)
}).strict();

export const reportDtoSchema = z.object({
  id: z.string().uuid(),
  kind: reportKindSchema,
  status: reportStatusSchema,
  requestedById: z.string().uuid().nullable(),
  fromDate: z.coerce.date(),
  toDate: z.coerce.date(),
  params: z.record(z.string(), z.unknown()),
  rowCount: z.number().int().nullable(),
  fileKey: z.string().nullable(),
  error: z.string().nullable(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
  completedAt: z.coerce.date().nullable()
});

export type ReportKind = z.infer<typeof reportKindSchema>;
export type ReportStatus = z.infer<typeof reportStatusSchema>;
export type CreateReportInput = z.infer<typeof createReportSchema>;
export type ReportListQuery = z.infer<typeof reportListQuerySchema>;
export type ReportDto = z.infer<typeof reportDtoSchema>;

export const reportCompleteSchema = z.object({
  rowCount: z.coerce.number().int().min(0).optional(),
  fileKey: z.string().min(1).max(500).optional()
}).strict();
export type ReportCompleteInput = z.infer<typeof reportCompleteSchema>;

export const reportFailSchema = z.object({
  error: z.string().min(1).max(2000)
}).strict();
export type ReportFailInput = z.infer<typeof reportFailSchema>;
