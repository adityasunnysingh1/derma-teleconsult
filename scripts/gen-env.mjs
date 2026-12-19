import { randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';

const PLACEHOLDERS = [
  'dev-only-placeholder-change-me-0000000000000000',
  'dev-only-placeholder-change-me-1111111111111111',
  'dev-only-placeholder-change-me-2222222222222222',
  'dev-only-placeholder-change-me-3333333333333333',
  'dev-only-placeholder-change-me-4444444444444444',
];

if (!existsSync('.env')) {
  let s = readFileSync('.env.example', 'utf8');
  for (const p of PLACEHOLDERS) s = s.replace(p, randomBytes(32).toString('hex'));
  if (s.includes('dev-only-placeholder')) {
    console.error('Placeholder replacement failed - check .env.example');
    process.exit(1);
  }
  writeFileSync('.env', s);
  console.log('Created .env with freshly generated secrets');
} else {
  const s = readFileSync('.env', 'utf8');
  const appends = [];
  if (!/^OTP_PEPPER=/m.test(s)) appends.push(`OTP_PEPPER=${randomBytes(32).toString('hex')}`);
  if (!/^ADMIN_TOTP_ENC_KEY=/m.test(s)) appends.push(`ADMIN_TOTP_ENC_KEY=${randomBytes(32).toString('hex')}`);
  if (!/^ADMIN_SEED_EMAIL=/m.test(s)) appends.push('ADMIN_SEED_EMAIL=admin@derma.local');
  if (!/^ADMIN_SEED_PASSWORD=/m.test(s)) appends.push('ADMIN_SEED_PASSWORD=ChangeMe-Admin-123');
  if (!/^STORAGE_DRIVER=/m.test(s)) appends.push('STORAGE_DRIVER=local');
  if (!/^STORAGE_LOCAL_DIR=/m.test(s)) appends.push('STORAGE_LOCAL_DIR=.data/uploads');
  if (!/^PAYMENT_WEBHOOK_SECRET=/m.test(s)) appends.push(`PAYMENT_WEBHOOK_SECRET=${randomBytes(32).toString('hex')}`);
  if (!/^PAYMENT_CURRENCY=/m.test(s)) appends.push('PAYMENT_CURRENCY=INR');
  if (appends.length) {
    appendFileSync('.env', '\n' + appends.join('\n') + '\n');
    console.log('Appended to .env: ' + appends.map((a) => a.split('=')[0]).join(', '));
  } else {
    console.log('.env OK (left untouched)');
  }
}