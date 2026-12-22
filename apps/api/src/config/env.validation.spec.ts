import { describe, expect, it } from 'vitest';
import { validateEnv } from './env.validation';

const base = {
  NODE_ENV: 'test',
  PORT: '3000',
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  DATABASE_URL_UNPOOLED: 'postgresql://u:p@localhost:5432/db',
  JWT_ACCESS_SECRET: 'a'.repeat(40),
  JWT_REFRESH_SECRET: 'b'.repeat(40),
  OTP_PEPPER: 'c'.repeat(40),
  ADMIN_TOTP_ENC_KEY: 'ab12'.repeat(16),
};

describe('validateEnv (fail-fast config guard)', () => {
  it('parses a valid env and coerces PORT to a number', () => {
    const env = validateEnv({ ...base });
    expect(env.PORT).toBe(3000);
    expect(env.OTP_DEV_MODE).toBe(false);
    expect(env.STORAGE_DRIVER).toBe('local');
    expect(env.PAYMENT_CURRENCY).toBe('INR');
  });

  it("treats the string 'false' as false, not truthy", () => {
    expect(validateEnv({ ...base, OTP_DEV_MODE: 'false' }).OTP_DEV_MODE).toBe(false);
    expect(validateEnv({ ...base, OTP_DEV_MODE: 'true' }).OTP_DEV_MODE).toBe(true);
  });

  it('rejects OTP_DEV_MODE=true in production', () => {
    expect(() => validateEnv({ ...base, NODE_ENV: 'production', OTP_DEV_MODE: 'true' })).toThrow(/OTP_DEV_MODE/);
  });

  it('allows OTP_DEV_MODE=true in staging', () => {
    expect(validateEnv({ ...base, NODE_ENV: 'staging', OTP_DEV_MODE: 'true' }).OTP_DEV_MODE).toBe(true);
  });

  it('rejects short JWT secrets', () => {
    expect(() => validateEnv({ ...base, JWT_ACCESS_SECRET: 'short' })).toThrow();
  });

  it('rejects a missing OTP pepper', () => {
    const { OTP_PEPPER: _omit, ...rest } = base;
    expect(() => validateEnv(rest)).toThrow();
  });

  it('rejects a non-hex ADMIN_TOTP_ENC_KEY', () => {
    expect(() => validateEnv({ ...base, ADMIN_TOTP_ENC_KEY: 'z'.repeat(64) })).toThrow();
  });

  it('rejects a malformed DATABASE_URL', () => {
    expect(() => validateEnv({ ...base, DATABASE_URL: 'not-a-url' })).toThrow();
  });

  it('requires S3 credentials when the s3 driver is selected', () => {
    expect(() => validateEnv({ ...base, STORAGE_DRIVER: 's3' })).toThrow(/S3_BUCKET/);
    const ok = validateEnv({
      ...base, STORAGE_DRIVER: 's3', S3_BUCKET: 'derma-images',
      S3_ACCESS_KEY_ID: 'key', S3_SECRET_ACCESS_KEY: 'secret',
    });
    expect(ok.STORAGE_DRIVER).toBe('s3');
  });

  it('allows the payment stub outside production (dev/test/staging)', () => {
    expect(validateEnv({ ...base, NODE_ENV: 'test' }).RAZORPAY_KEY_ID).toBeUndefined();
    expect(validateEnv({ ...base, NODE_ENV: 'staging' }).PAYMENT_WEBHOOK_SECRET).toBeTruthy();
  });

  it('BR-04 guard: rejects production with no real payment provider', () => {
    expect(() => validateEnv({ ...base, NODE_ENV: 'production' })).toThrow(/payment provider/);
    const ok = validateEnv({
      ...base, NODE_ENV: 'production',
      RAZORPAY_KEY_ID: 'rzp_live_x', RAZORPAY_KEY_SECRET: 'sec_x', RAZORPAY_WEBHOOK_SECRET: 'wh_x',
      MSG91_AUTH_KEY: 'msg91_key_x', MSG91_TEMPLATE_ID: 'tpl_x',
    });
    expect(ok.RAZORPAY_KEY_ID).toBe('rzp_live_x');
  });

  it('FR-01 guard: rejects production with no real SMS provider', () => {
    expect(() => validateEnv({
      ...base, NODE_ENV: 'production',
      RAZORPAY_KEY_ID: 'rzp_live_x', RAZORPAY_KEY_SECRET: 'sec_x', RAZORPAY_WEBHOOK_SECRET: 'wh_x',
    })).toThrow(/SMS provider/);
  });
});