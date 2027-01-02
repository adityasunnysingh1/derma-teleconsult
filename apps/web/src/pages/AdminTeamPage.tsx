import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useToast } from '../components/Toast';
import { Button, EmptyState } from '../components/ui';
import { createInvite, listInvites, revokeInvite, listAdmins, setAdminRole, suspendAdmin, reactivateAdmin, type AdminRow, type InviteRow, type AdminRole } from '../lib/admin-team-api';
import '../styles-admin-team.css';

const TTL = [{ h: 1, l: '1 hour' }, { h: 12, l: '12 hours' }, { h: 24, l: '24 hours' }, { h: 48, l: '2 days' }, { h: 168, l: '7 days' }];
const RolePill = ({ role }: { role: AdminRole }) => <span className={`role-pill ${role === 'SUPER_ADMIN' ? 'is-super' : 'is-admin'}`}>{role === 'SUPER_ADMIN' ? 'Super-admin' : 'Admin'}</span>;
const StatusPill = ({ s }: { s: AdminRow['status'] }) => <span className={`status-pill ${s === 'ACTIVE' ? 'is-active' : 'is-suspended'}`}>{s === 'ACTIVE' ? 'Active' : 'Suspended'}</span>;
const InvPill = ({ s }: { s: InviteRow['status'] }) => { const m: Record<InviteRow['status'], string> = { OUTSTANDING: 'is-out', USED: 'is-used', REVOKED: 'is-rev', EXPIRED: 'is-exp' }; const t: Record<InviteRow['status'], string> = { OUTSTANDING: 'Outstanding', USED: 'Used', REVOKED: 'Revoked', EXPIRED: 'Expired' }; return <span className={`invite-pill ${m[s]}`}>{t[s]}</span>; };

export default function AdminTeamPage() {
  const navigate = useNavigate(); const toast = useToast();
  const [admins, setAdmins] = useState<AdminRow[] | null>(null);
  const [invites, setInvites] = useState<InviteRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [notSuper, setNotSuper] = useState(false);
  const [modal, setModal] = useState(false);
  const [issued, setIssued] = useState<{ code: string; link: string; role: AdminRole; email: string | null; expiresAt: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setErr(null);
    try { const [a, i] = await Promise.all([listAdmins(), listInvites()]); setAdmins(a); setInvites(i); setNotSuper(false); }
    catch (e: unknown) { const st = (e as { status?: number }).status; if (st === 403) { setNotSuper(true); setAdmins(null); setInvites(null); return; } setErr(e instanceof Error ? e.message : 'Could not load the team.'); }
  }, []);
  useEffect(() => { void reload(); }, [reload]);
  const outstanding = useMemo(() => (invites ?? []).filter((x) => x.status === 'OUTSTANDING'), [invites]);
  const copy = async (t: string, w: string) => { try { await navigator.clipboard.writeText(t); toast.push('success', `${w} copied.`); } catch { toast.push('info', 'Copy failed - select and copy manually.'); } };
  const act = async (id: string, fn: () => Promise<unknown>, msg: string) => { setBusy(id); try { await fn(); toast.push('success', msg); await reload(); } catch (e: unknown) { toast.push('error', (e as { message?: string }).message ?? 'Action failed.'); } finally { setBusy(null); } };

  if (notSuper) return (<div className="team-wrap"><div className="card team-lock"><EmptyState emoji={'🔒'} title="Super-admin access required" note="Only a super-admin can invite and manage admins. Ask an existing super-admin to promote you, or sign in with a super-admin account." action={<Button variant="soft" onClick={() => navigate('/admin/login')}>Switch account</Button>} /></div></div>);

  return (
    <div className="team-wrap">
      <header className="team-head">
        <div><h1>Team &amp; access</h1><p className="muted">Invite colleagues, assign roles, and keep the console secure with single-use, expiring codes.</p></div>
        <div className="team-head-actions"><Button variant="soft" onClick={() => void reload()}>Refresh</Button><Button onClick={() => { setIssued(null); setModal(true); }}>+ Invite admin</Button></div>
      </header>
      {err && <div className="card"><EmptyState emoji={'⚠️'} title="Could not load the team" note={err} action={<Button variant="soft" onClick={() => void reload()}>Retry</Button>} /></div>}
      <div className="team-grid">
        <section className="card team-card">
          <div className="team-card-head"><h2>Administrators</h2><span className="muted">{admins ? `${admins.length} total` : '...'}</span></div>
          {admins === null && !err ? <div className="skeleton" style={{ height: 180 }} /> : null}
          {admins && admins.length === 0 ? <p className="muted">No admins yet.</p> : null}
          {admins && admins.length > 0 && (
            <div className="table-scroll"><table className="admin-table">
              <thead><tr><th>Email</th><th>Role</th><th>Status</th><th>2FA</th><th>Last login</th><th /></tr></thead>
              <tbody>{admins.map((a) => (
                <tr key={a.userId} className={a.status === 'SUSPENDED' ? 'is-dim' : ''}>
                  <td data-label="Email"><span className="mono">{a.email ?? '-'}</span></td>
                  <td data-label="Role"><RolePill role={a.role} /></td>
                  <td data-label="Status"><StatusPill s={a.status} /></td>
                  <td data-label="2FA">{a.totpEnabled ? <span className="ok-dot" title="Enrolled">*</span> : <span className="warn-dot" title="Not enrolled">o</span>}</td>
                  <td data-label="Last login" className="muted">{a.lastLoginAt ? new Date(a.lastLoginAt).toLocaleString() : 'Never'}</td>
                  <td className="row-actions">
                    {a.role === 'ADMIN' ? <Button variant="ghost" disabled={busy === a.userId} onClick={() => act(a.userId, () => setAdminRole(a.userId, 'SUPER_ADMIN'), 'Promoted to super-admin.')}>Make super</Button> : <Button variant="ghost" disabled={busy === a.userId} onClick={() => act(a.userId, () => setAdminRole(a.userId, 'ADMIN'), 'Demoted to admin.')}>Demote</Button>}
                    {a.status === 'ACTIVE' ? <Button variant="ghost" disabled={busy === a.userId} onClick={() => act(a.userId, () => suspendAdmin(a.userId), 'Admin suspended.')}>Suspend</Button> : <Button variant="ghost" disabled={busy === a.userId} onClick={() => act(a.userId, () => reactivateAdmin(a.userId), 'Admin reactivated.')}>Reactivate</Button>}
                  </td>
                </tr>))}</tbody>
            </table></div>
          )}
        </section>
        <section className="card team-card">
          <div className="team-card-head"><h2>Invitations</h2><span className="muted">{outstanding.length} outstanding</span></div>
          {invites === null && !err ? <div className="skeleton" style={{ height: 180 }} /> : null}
          {invites && invites.length === 0 ? <EmptyState emoji={'*'} title="No invitations yet" note="Use Invite admin to generate a single-use code." /> : null}
          {invites && invites.length > 0 && (
            <ul className="invite-list">{invites.map((iv) => (
              <li key={iv.id} className={`invite-row ${iv.status === 'OUTSTANDING' ? '' : 'is-spent'}`}>
                <div className="invite-main">
                  <div className="invite-top"><RolePill role={iv.role} /><InvPill s={iv.status} /></div>
                  <div className="invite-meta muted">
                    {iv.email ? <span>bound to <span className="mono">{iv.email}</span></span> : <span>any email (single-use)</span>}
                    <span> - expires {new Date(iv.expiresAt).toLocaleString()}</span>
                    {iv.createdByEmail ? <span> - by <span className="mono">{iv.createdByEmail}</span></span> : null}
                    {iv.usedByEmail ? <span> - used by <span className="mono">{iv.usedByEmail}</span></span> : null}
                  </div>
                </div>
                {iv.status === 'OUTSTANDING' && <Button variant="ghost" disabled={busy === iv.id} onClick={() => act(iv.id, () => revokeInvite(iv.id), 'Invitation revoked.')}>Revoke</Button>}
              </li>))}</ul>
          )}
        </section>
      </div>
      {modal && <InviteModal onClose={() => setModal(false)} onIssued={(r) => { setIssued(r); setModal(false); void reload(); }} onError={(m) => toast.push('error', m)} />}
      {issued && (
        <div className="card issued-card" role="status" aria-live="polite">
          <div className="issued-warn">This code is shown once. Copy it now - it cannot be retrieved later.</div>
          <label className="issued-label">Invite code</label>
          <div className="code-box"><code className="mono">{issued.code}</code><Button variant="soft" onClick={() => void copy(issued.code, 'Code')}>Copy</Button></div>
          <label className="issued-label">Shareable link</label>
          <div className="code-box"><code className="mono link">{issued.link}</code><Button variant="soft" onClick={() => void copy(issued.link, 'Link')}>Copy link</Button></div>
          <p className="muted">Grants <RolePill role={issued.role} /> {issued.email ? <>bound to <span className="mono">{issued.email}</span></> : 'to any email'} - expires {new Date(issued.expiresAt).toLocaleString()}.</p>
          <Button variant="ghost" onClick={() => setIssued(null)}>Done</Button>
        </div>
      )}
    </div>
  );
}

function InviteModal({ onClose, onIssued, onError }: { onClose: () => void; onIssued: (r: { code: string; link: string; role: AdminRole; email: string | null; expiresAt: string }) => void; onError: (m: string) => void }) {
  const [role, setRole] = useState<AdminRole>('ADMIN');
  const [email, setEmail] = useState(''); const [ttl, setTtl] = useState(48); const [totp, setTotp] = useState(''); const [busy, setBusy] = useState(false);
  const submit = async () => { setBusy(true); try { const res = await createInvite({ role, email: email.trim() || undefined, ttlHours: ttl, stepUpTotpCode: role === 'SUPER_ADMIN' ? totp.trim() : undefined }); onIssued({ ...res, link: `${window.location.origin}/admin/invite/${res.code}` }); } catch (e: unknown) { onError((e as { message?: string }).message ?? 'Could not create the invite.'); } finally { setBusy(false); } };
  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" role="dialog" aria-modal="true" aria-label="Invite admin">
        <div className="modal-head"><h3>Invite an admin</h3><button className="modal-x" onClick={onClose} aria-label="Close">x</button></div>
        <div className="modal-body">
          <label className="field"><span>Role</span><select value={role} onChange={(e) => setRole(e.target.value as AdminRole)}><option value="ADMIN">Admin - manage doctors and cases</option><option value="SUPER_ADMIN">Super-admin - can also invite others</option></select></label>
          {role === 'SUPER_ADMIN' && <div className="callout warn">Minting a super-admin requires your 2FA step-up code.</div>}
          <label className="field"><span>Email binding <em className="muted">(optional - blank for a single-use link)</em></span><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="colleague@clinic.com" autoComplete="off" /></label>
          <label className="field"><span>Expires after</span><select value={ttl} onChange={(e) => setTtl(Number(e.target.value))}>{TTL.map((o) => <option key={o.h} value={o.h}>{o.l}</option>)}</select></label>
          {role === 'SUPER_ADMIN' && <label className="field"><span>Your 2FA code</span><input inputMode="numeric" maxLength={6} value={totp} onChange={(e) => setTotp(e.target.value.replace(/\D/g, ''))} placeholder="123456" autoComplete="one-time-code" /></label>}
        </div>
        <div className="modal-foot"><Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button><Button loading={busy} onClick={() => void submit()}>Generate code</Button></div>
      </div>
    </div>
  );
}