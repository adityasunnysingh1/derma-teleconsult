import { randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';

const PLACEHOLDERS = [
  'dev-only-placeholder-change-me-0000000000000000',
  'dev-only-placeholder-change-me-1111111111111111',
  'dev-only-placeholder-change-me-2222222222222222',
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
  if (!/^OTP_PEPPER=/m.test(s)) {
    appendFileSync('.env', `\nOTP_PEPPER=${randomBytes(32).toString('hex')}\n`);
    console.log('Appended OTP_PEPPER to existing .env');
  } else {
    console.log('.env OK (left untouched)');
  }
}