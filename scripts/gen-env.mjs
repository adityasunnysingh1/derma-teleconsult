import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

if (existsSync('.env')) {
  console.log('.env already exists - left untouched');
  process.exit(0);
}

let s = readFileSync('.env.example', 'utf8');
s = s
  .replace('dev-only-placeholder-change-me-0000000000000000', randomBytes(32).toString('hex'))
  .replace('dev-only-placeholder-change-me-1111111111111111', randomBytes(32).toString('hex'));

if (s.includes('dev-only-placeholder')) {
  console.error('Placeholder replacement failed - check .env.example');
  process.exit(1);
}

writeFileSync('.env', s);
console.log('Created .env with freshly generated JWT secrets');