import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '../components/ui';
import { useToast } from '../components/Toast';
import { adminLogin, setAdminToken } from '../lib/admin-api';

export default function AdminLoginPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totp, setTotp] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const submit = async () => {
    setErr(null);
    setBusy(true);
    try {
      const res = await adminLogin({
        email: email.trim(),
        password,
        totpCode: totp.trim() === '' ? undefined : totp.trim(),
      });
      setAdminToken(res.accessToken);
      toast.push('success', 'Signed in as admin.');
      navigate('/admin/doctors');
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Admin sign-in failed.';
      setErr(msg);
      toast.push('error', msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-shell auth-shell--admin">
      <main className="auth-form auth-form--narrow">
        <header className="auth-head auth-head--admin">
          <span className="auth-admin-mark" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 3l7 3v5c0 4.5-3 7.6-7 9-4-1.4-7-4.5-7-9V6z" />
              <path d="M9 12l2 2 4-4" />
            </svg>
          </span>
          <h1>Admin sign-in</h1>
          <p className="muted">Separate admin session. Does not affect patient or doctor sign-in.</p>
        </header>

        {err && <div className="auth-error" role="alert">{err}</div>}

        <form className="stack" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          <label className="auth-field">
            <span className="auth-field-label">Email</span>
            <input className="input auth-input" type="email" value={email} autoFocus onChange={(e) => setEmail(e.target.value)} placeholder="admin@example.com" autoComplete="username" />
          </label>
          <label className="auth-field">
            <span className="auth-field-label">Password</span>
            <input className="input auth-input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" autoComplete="current-password" />
          </label>
          <label className="auth-field">
            <span className="auth-field-label">TOTP code <span className="auth-opt">(if enabled)</span></span>
            <input className="input auth-input" inputMode="numeric" value={totp} onChange={(e) => setTotp(e.target.value)} placeholder="6-digit code" autoComplete="one-time-code" />
          </label>
          <Button type="submit" loading={busy} className="auth-submit">Sign in</Button>
        </form>
      </main>
    </div>
  );
}