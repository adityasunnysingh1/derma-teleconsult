import { PrismaClient } from '@prisma/client';
import { randomBytes, scryptSync } from 'node:crypto';

const prisma = new PrismaClient();
const env = process.env.NODE_ENV ?? 'development';
const email = process.env.ADMIN_SEED_EMAIL ?? 'admin@derma.local';
const DEV_DEFAULT = 'ChangeMe-Admin-123';

try {
  const existing = await prisma.user.findFirst({ where: { email, role: 'ADMIN' } });
  if (existing) {
    const cred = await prisma.adminCredential.findUnique({ where: { userId: existing.id } });
    if (cred && cred.role !== 'SUPER_ADMIN') {
      await prisma.adminCredential.update({ where: { userId: existing.id }, data: { role: 'SUPER_ADMIN' } });
      console.log(`Promoted existing admin ${email} to SUPER_ADMIN`);
    }
    console.log(`Admin ${email} already exists - skipping (idempotent)`);
  } else {
    const password = process.env.ADMIN_SEED_PASSWORD ?? '';
    if (!password || password.length < 10) {
      console.error('ADMIN_SEED_PASSWORD must be set and at least 10 characters');
      process.exit(1);
    }
    if (password === DEV_DEFAULT && env !== 'development' && env !== 'test') {
      console.error('Refusing the default admin password outside development. Set a strong ADMIN_SEED_PASSWORD.');
      process.exit(1);
    }
    const salt = randomBytes(16);
    const hash = scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
    const passwordHash = `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
    const admin = await prisma.user.create({
      data: {
        phone: '+910000000000',
        email,
        role: 'ADMIN',
        adminCredential: { create: { passwordHash, role: 'SUPER_ADMIN' } },
      },
    });
    console.log(`Created admin ${email} (${admin.id})`);
  }
} finally {
  await prisma.$disconnect();
}
