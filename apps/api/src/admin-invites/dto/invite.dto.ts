import { z } from 'zod';

export const adminRoleSchema = z.enum(['ADMIN', 'SUPER_ADMIN']);
export type AdminRoleValue = z.infer<typeof adminRoleSchema>;

// TTL bounded 1h..7d; email binding optional (empty => unbound, still single-use).
export const createInviteSchema = z.object({
  role: adminRoleSchema.default('ADMIN'),
  email: z
    .union([z.literal(''), z.string().trim().email()])
    .optional()
    .transform((v) => (v ? v.toLowerCase() : null)),
  ttlHours: z.number().int().min(1).max(168).default(48),
  stepUpTotpCode: z.string().regex(/^\d{6}$/).optional(),
});
export type CreateInviteInput = z.infer<typeof createInviteSchema>;

export const redeemInviteSchema = z.object({
  code: z.string().regex(/^[0-9a-f]{64}$/i, 'Invalid invite code'),
  email: z.string().trim().email().transform((v) => v.toLowerCase()),
  password: z.string().min(10, 'At least 10 characters').max(200),
  name: z.string().trim().min(2).max(120),
});
export type RedeemInviteInput = z.infer<typeof redeemInviteSchema>;

export const setAdminRoleSchema = z.object({ role: adminRoleSchema });
export type SetAdminRoleInput = z.infer<typeof setAdminRoleSchema>;
