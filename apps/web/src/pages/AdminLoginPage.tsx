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

  const submit = async () => {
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
      toast.push('error', e instanceof Error ? e.message : 'Admin sign-in failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="case-wrap">
      <div className="card">
        <h1>Admin sign-in</h1>
        <p className="muted">Separate admin session. Does not affect patient/doctor sign-in.</p>
        <div className="case-flags">
          <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="admin@example.com" aria-label="Admin email" />
          <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" aria-label="Admin password" />
          <input className="input" inputMode="numeric" value={totp} onChange={(e) => setTotp(e.target.value)} placeholder="TOTP (if enabled)" aria-label="TOTP code" />
          <Button loading={busy} onClick={() => void submit()}>Sign in</Button>
        </div>
      </div>
    </div>
  );
}