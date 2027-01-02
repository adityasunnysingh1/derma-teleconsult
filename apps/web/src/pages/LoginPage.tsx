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

const STEPS: { key: Step; label: string }[] = [
  { key: 'phone', label: 'Number' },
  { key: 'otp', label: 'Code' },
  { key: 'profile', label: 'Profile' },
];

function maskPhone(p: string): string {
  const t = p.trim();
  if (t.length < 7) return t;
  return t.slice(0, 5) + '...' + t.slice(-2);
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
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (cooldown <= 0) return;
    const id = window.setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => window.clearTimeout(id);
  }, [cooldown]);

  const sendOtp = async () => {
    setErr(null);
    const parsed = phoneSchema.safeParse(phone.trim());
    if (!parsed.success) {
      const msg = 'Enter a valid Indian mobile, e.g. +919876543210';
      setErr(msg);
      toast.push('error', msg);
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
      const msg = errMessage(e);
      setErr(msg);
      toast.push('error', msg);
    } finally {
      setBusy(false);
    }
  };

  const verify = async (value: string) => {
    if (busy || value.length !== 6) return;
    setErr(null);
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
      const msg = errMessage(e);
      setErr(msg);
      toast.push('error', msg);
      setCode('');
    } finally {
      setBusy(false);
    }
  };

  const finishRegistration = async () => {
    setErr(null);
    const input: RegisterInput = {
      registrationToken,
      name: name.trim(),
      dob,
      gender: gender as RegisterInput['gender'],
      preferredLanguage: language as RegisterInput['preferredLanguage'],
    };
    const parsed = registerSchema.safeParse(input);
    if (!parsed.success) {
      const msg = parsed.error.issues[0]?.message ?? 'Please check the form.';
      setErr(msg);
      toast.push('error', msg);
      return;
    }
    setBusy(true);
    try {
      const user = await completeRegistration(parsed.data);
      toast.push('success', `All set, ${user.name ?? 'welcome'}!`);
      navigate(from, { replace: true });
    } catch (e) {
      const msg = errMessage(e);
      setErr(msg);
      toast.push('error', msg);
    } finally {
      setBusy(false);
    }
  };

  const activeIndex = STEPS.findIndex((s) => s.key === step);

  return (
    <div className="auth-shell">
      <aside className="auth-brand" aria-hidden="true">
        <div className="auth-brand-mark">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 4l1.6 4.4L18 10l-4.4 1.6L12 16l-1.6-4.4L6 10l4.4-1.6z" />
            <path d="M18.5 14l.6 1.6 1.6.6-1.6.6-.6 1.6-.6-1.6-1.6-.6 1.6-.6z" />
          </svg>
        </div>
        <h2 className="auth-brand-title">Derma Teleconsult</h2>
        <p className="auth-brand-sub">Licensed dermatologists, on your schedule.</p>
        <ul className="auth-trust">
          <li><span className="auth-trust-dot" />Verified &amp; rated specialists</li>
          <li><span className="auth-trust-dot" />Chat, video &amp; follow-up modes</li>
          <li><span className="auth-trust-dot" />Secure, audit-logged records</li>
        </ul>
      </aside>

      <main className="auth-form">
        <header className="auth-head">
          <h1>{step === 'profile' ? 'Create your profile' : step === 'otp' ? 'Enter your code' : 'Sign in or register'}</h1>
          <p className="muted">{step === 'profile' ? 'A few details so your doctor can personalise care.' : step === 'otp' ? 'We sent a 6-digit code to ' + maskPhone(phone) : 'Use your mobile number. No password needed.'}</p>
        </header>

        <ol className="auth-stepbar">
          {STEPS.map((s, i) => (
            <li key={s.key} className={i === activeIndex ? 'is-active' : i < activeIndex ? 'is-done' : ''}>
              <span className="auth-step-num">{String(i + 1)}</span>
              <span className="auth-step-label">{s.label}</span>
            </li>
          ))}
        </ol>

        {err && <div className="auth-error" role="alert">{err}</div>}

        {step === 'phone' && (
          <form className="stack" onSubmit={(e) => { e.preventDefault(); void sendOtp(); }}>
            <label className="auth-field">
              <span className="auth-field-label">Mobile number</span>
              <span className="auth-input-wrap">
                <span className="auth-prefix">+91</span>
                <input
                  className="input auth-input"
                  type="tel"
                  inputMode="tel"
                  value={phone}
                  autoFocus
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="9876543210"
                  autoComplete="tel"
                  aria-label="Mobile number"
                />
              </span>
            </label>
            <Button type="submit" loading={busy} className="auth-submit">Send OTP</Button>
            {import.meta.env.DEV && <p className="auth-dev">Dev mode OTP: {OTP_LIMITS.DEV_CODE}</p>}
            <p className="auth-admin">
              Administrator? <a className="auth-admin-link" href="/admin/login">Sign in to the console</a>
            </p>
          </form>
        )}

        {step === 'otp' && (
          <div className="stack">
            <p className="muted auth-otp-hint">Enter the 6-digit code sent to <strong>{maskPhone(phone)}</strong></p>
            <OtpInput value={code} onChange={setCode} onComplete={verify} disabled={busy} />
            <Button onClick={() => verify(code)} loading={busy} disabled={code.length !== 6} className="auth-submit">Verify</Button>
            <div className="row-between">
              <button type="button" className="link" onClick={() => { setStep('phone'); setErr(null); }}>Change number</button>
              <button type="button" className="link" onClick={sendOtp} disabled={cooldown > 0 || busy}>
                {cooldown > 0 ? 'Resend in ' + cooldown + 's' : 'Resend OTP'}
              </button>
            </div>
          </div>
        )}

        {step === 'profile' && (
          <form className="stack" onSubmit={(e) => { e.preventDefault(); void finishRegistration(); }}>
            <label className="auth-field">
              <span className="auth-field-label">Full name</span>
              <input className="input auth-input" value={name} autoFocus onChange={(e) => setName(e.target.value)} placeholder="Your name" />
            </label>
            <label className="auth-field">
              <span className="auth-field-label">Date of birth</span>
              <input className="input auth-input" type="date" value={dob} onChange={(e) => setDob(e.target.value)} />
            </label>
            <div className="grid-2">
              <label className="auth-field">
                <span className="auth-field-label">Gender</span>
                <select className="input auth-input" value={gender} onChange={(e) => setGender(e.target.value)}>
                  <option value="MALE">Male</option>
                  <option value="FEMALE">Female</option>
                  <option value="OTHER">Other</option>
                </select>
              </label>
              <label className="auth-field">
                <span className="auth-field-label">Language</span>
                <select className="input auth-input" value={language} onChange={(e) => setLanguage(e.target.value)}>
                  <option value="en">English</option>
                  <option value="hi">Hindi</option>
                </select>
              </label>
            </div>
            <Button type="submit" loading={busy} className="auth-submit">Create account</Button>
          </form>
        )}
      </main>
    </div>
  );
}