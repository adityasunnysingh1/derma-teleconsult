import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { OTP_LIMITS, phoneSchema, registerSchema } from '@derma/contracts';
import type { RegisterInput } from '@derma/contracts';
import { useAuth } from '../lib/auth';
import { isRegistrationChallenge, requestOtp } from '../lib/auth-api';
import { ApiError } from '../lib/api';
import { useToast } from '../components/Toast';
import { OtpInput } from '../components/OtpInput';
import { Button } from '../components/ui';

type Step = 'phone' | 'otp' | 'profile';

function errMessage(e: unknown): string {
  return e instanceof ApiError ? e.message : 'Something went wrong. Please try again.';
}

export default function LoginPage() {
  const { verifyOtp, completeRegistration } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? '/';

  const [step, setStep] = useState<Step>('phone');
  const [phone, setPhone] = useState('+91');
  const [code, setCode] = useState('');
  const [registrationToken, setRegistrationToken] = useState('');
  const [name, setName] = useState('');
  const [dob, setDob] = useState('');
  const [gender, setGender] = useState('MALE');
  const [language, setLanguage] = useState('en');
  const [busy, setBusy] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const id = window.setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => window.clearTimeout(id);
  }, [cooldown]);

  const sendOtp = async () => {
    const parsed = phoneSchema.safeParse(phone.trim());
    if (!parsed.success) {
      toast.push('error', 'Enter a valid Indian mobile, e.g. +919876543210');
      return;
    }
    setBusy(true);
    try {
      await requestOtp(parsed.data);
      setStep('otp');
      setCode('');
      setCooldown(OTP_LIMITS.RESEND_COOLDOWN_SECONDS);
      toast.push('info', 'OTP sent. Check your phone.');
    } catch (e) {
      toast.push('error', errMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const verify = async (value: string) => {
    if (busy || value.length !== 6) return;
    setBusy(true);
    try {
      const res = await verifyOtp(phone.trim(), value);
      if (isRegistrationChallenge(res)) {
        setRegistrationToken(res.registrationToken);
        setStep('profile');
        toast.push('info', 'Welcome! Tell us a little about you.');
      } else {
        toast.push('success', `Welcome back, ${res.user.name ?? 'there'}!`);
        navigate(from, { replace: true });
      }
    } catch (e) {
      toast.push('error', errMessage(e));
      setCode('');
    } finally {
      setBusy(false);
    }
  };

  const finishRegistration = async () => {
    const input: RegisterInput = {
      registrationToken,
      name: name.trim(),
      dob,
      gender: gender as RegisterInput['gender'],
      preferredLanguage: language as RegisterInput['preferredLanguage'],
    };
    const parsed = registerSchema.safeParse(input);
    if (!parsed.success) {
      toast.push('error', parsed.error.issues[0]?.message ?? 'Please check the form.');
      return;
    }
    setBusy(true);
    try {
      const user = await completeRegistration(parsed.data);
      toast.push('success', `All set, ${user.name ?? 'welcome'}!`);
      navigate(from, { replace: true });
    } catch (e) {
      toast.push('error', errMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-wrap">
      <div className="auth-card card">
        <div className="auth-hero">
          <span className="auth-logo" aria-hidden="true">✦</span>
          <h1>Derma Teleconsult</h1>
          <p className="muted">Licensed dermatologists, on your schedule.</p>
        </div>

        <div className="steps" aria-hidden="true">
          <span className={step === 'phone' ? 'dot active' : 'dot'} />
          <span className={step === 'otp' ? 'dot active' : 'dot'} />
          <span className={step === 'profile' ? 'dot active' : 'dot'} />
        </div>

        {step === 'phone' && (
          <div className="stack">
            <label className="field">
              <span>Mobile number</span>
              <input
                className="input"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+919876543210"
                autoComplete="tel"
              />
            </label>
            <Button onClick={sendOtp} loading={busy}>Send OTP</Button>
            {import.meta.env.DEV && <p className="hint">Dev mode OTP: {OTP_LIMITS.DEV_CODE}</p>}
          </div>
        )}

        {step === 'otp' && (
          <div className="stack">
            <p className="muted">Enter the 6-digit code sent to {phone}</p>
            <OtpInput value={code} onChange={setCode} onComplete={verify} disabled={busy} />
            <Button onClick={() => verify(code)} loading={busy} disabled={code.length !== 6}>Verify</Button>
            <div className="row-between">
              <button className="link" onClick={() => setStep('phone')}>Change number</button>
              <button className="link" onClick={sendOtp} disabled={cooldown > 0 || busy}>
                {cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend OTP'}
              </button>
            </div>
          </div>
        )}

        {step === 'profile' && (
          <div className="stack">
            <label className="field">
              <span>Full name</span>
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" />
            </label>
            <label className="field">
              <span>Date of birth</span>
              <input className="input" type="date" value={dob} onChange={(e) => setDob(e.target.value)} />
            </label>
            <div className="grid-2">
              <label className="field">
                <span>Gender</span>
                <select className="input" value={gender} onChange={(e) => setGender(e.target.value)}>
                  <option value="MALE">Male</option>
                  <option value="FEMALE">Female</option>
                  <option value="OTHER">Other</option>
                </select>
              </label>
              <label className="field">
                <span>Language</span>
                <select className="input" value={language} onChange={(e) => setLanguage(e.target.value)}>
                  <option value="en">English</option>
                  <option value="hi">Hindi</option>
                </select>
              </label>
            </div>
            <Button onClick={finishRegistration} loading={busy}>Create account</Button>
          </div>
        )}
      </div>
    </div>
  );
}
