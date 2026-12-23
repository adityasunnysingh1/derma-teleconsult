import { randomInt } from 'node:crypto';
import { hashPassword } from '../src/auth/admin-password';
import type { PrismaService } from '../src/prisma/prisma.service';

export const ADMIN_PASSWORD = 'Admin-Test-12345';
export const DEV_CODE = '000000';
export const newPhone = () => `+919${randomInt(100000000, 1000000000)}`;

export const patientProfile = {
  name: 'Test Patient',
  dob: '1996-05-10',
  gender: 'FEMALE',
  preferredLanguage: 'en',
};

export function doctorPayload(overrides: Record<string, unknown> = {}) {
  return {
    name: 'Dr Test Dermatologist',
    qualifications: 'MBBS, MD (Dermatology)',
    specialization: 'Acne and Pigmentation',
    experienceYears: 8,
    languages: ['en', 'hi'],
    registrationNumber: `MH-${randomInt(100000, 999999)}${randomInt(100000, 999999)}`,
    registrationCouncil: 'Maharashtra Medical Council',
    documents: [
      { kind: 'REGISTRATION_CERTIFICATE', fileName: 'reg-cert.pdf', mimeType: 'application/pdf', sizeBytes: 120_000 },
    ],
    ...overrides,
  };
}

export async function createAdmin(prisma: PrismaService) {
  const email = `admin-${randomInt(100000, 1000000)}@test.derma`;
  return prisma.user.create({
    data: {
      phone: `+918${randomInt(100000000, 1000000000)}`,
      email,
      role: 'ADMIN',
      adminCredential: { create: { passwordHash: hashPassword(ADMIN_PASSWORD) } },
    },
  });
}