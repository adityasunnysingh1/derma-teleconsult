import { useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Button } from '../components/ui';
import { redeemInvite, type AdminRole } from '../lib/admin-team-api';
import '../styles-admin-team.css';

export default function AdminInviteRedeemPage() {
  const { code: paramCode } = useParams();
  const [sp] = useSearchParams();
  const initial = useMemo(() => (paramCode ?? sp.get('code') ?? '').trim().toLowerCase(), [paramCode, sp]);
  const navigate = useNavigate();
  const [code, setCode] = useState(initial);
  const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [name, setName] = useState('');
  const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ email: string; role: AdminRole } | null>(null);
  const valid = /^[0-9a-f]{64}$/.test(code) && /\S+@\S+\.\S+/.test(email) && password.length >= 10 && name.trim().length >= 2;
  const submit = async () => { setBusy(true); setError(null); try { setDone(await redeemInvite({ code, email: email.trim(), password, name: name.trim() })); } catch (e: unknown) { setError((e as { message?: string }).message ?? 'Could not accept this invitation.'); } finally { setBusy(false); } };

  if (done) return (
    <div className="redeem-shell"><div className="card redeem-card redeem-done">
      <div className="redeem-badge">OK</div><h1>You are in</h1>
      <p className="muted">Admin account created for <strong>{done.email}</strong> ({done.role === 'SUPER_ADMIN' ? 'super-admin' : 'admin'}). Sign in - you will be asked to set up 2FA on first login.</p>
      <Button onClick={() => navigate('/admin/login')}>Go to admin sign-in</Button>
    </div></div>
  );

  return (
    <div className="redeem-shell"><div className="card redeem-card">
      <div className="redeem-head"><span className="redeem-brand">Derma</span><h1>Accept your admin invitation</h1><p className="muted">Enter the code from your inviter, then choose your credentials.</p></div>
      <label className="field"><span>Invite code</span><input className="mono" value={code} onChange={(e) => setCode(e.target.value.trim().toLowerCase())} placeholder="64-character code" autoComplete="off" spellCheck={false} /></label>
      <label className="field"><span>Work email</span><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@clinic.com" autoComplete="email" /></label>
      <label className="field"><span>Full name</span><input value={name} onChange={(e) => setName(e.target.value)} placeholder="Dr. Jane Doe" autoComplete="name" /></label>
      <label className="field"><span>Password <em className="muted">(min 10 characters)</em></span><input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="password" autoComplete="new-password" minLength={10} /></label>
      {error && <div className="callout error">{error}</div>}
      <Button loading={busy} disabled={!valid} onClick={() => void submit()}>{busy ? 'Creating...' : 'Create admin account'}</Button>
      <p className="redeem-foot muted">Already have an account? <a href="/admin/login">Sign in</a></p>
    </div></div>
  );
}