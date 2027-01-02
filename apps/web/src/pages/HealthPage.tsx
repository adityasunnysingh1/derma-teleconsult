import { useEffect, useState } from 'react';
import { API_ORIGIN } from '../lib/api';
import '../styles-mobile-polish.css';

interface HealthPayload { status?: string; db?: string; timestamp?: string; }
type Phase = 'checking' | 'waking' | 'ok' | 'error';

const MAX_ATTEMPTS = 6;

export default function HealthPage() {
  const [phase, setPhase] = useState<Phase>('checking');
  const [payload, setPayload] = useState<HealthPayload | null>(null);
  const [attempt, setAttempt] = useState(1);
  const [usedUrl, setUsedUrl] = useState('');
  const [runId, setRunId] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const candidates: string[] = API_ORIGIN
      ? [API_ORIGIN + '/health']
      : ['/health', 'http://localhost:3000/health'];

    async function probe(url: string): Promise<HealthPayload | null> {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 20000);
      try {
        const res = await fetch(url, { method: 'GET', signal: ctrl.signal });
        const text = await res.text();
        if (!res.ok) return null;
        try { return JSON.parse(text) as HealthPayload; } catch { return null; /* not JSON */ }
      } catch { return null; /* network drop or abort */ } finally { clearTimeout(timer); }
    }

    async function run(): Promise<void> {
      for (let i = 1; i <= MAX_ATTEMPTS; i += 1) {
        if (cancelled) return;
        setAttempt(i);
        setPhase(i === 1 ? 'checking' : 'waking');
        for (const url of candidates) {
          const p = await probe(url);
          if (cancelled) return;
          if (p) { setPayload(p); setUsedUrl(url); setPhase('ok'); return; }
        }
        if (i < MAX_ATTEMPTS) {
          await new Promise<void>((resolve) => { setTimeout(resolve, 2500 * i); });
        }
      }
      if (!cancelled) { setUsedUrl(candidates[0] ?? ''); setPhase('error'); }
    }

    void run();
    return () => { cancelled = true; };
  }, [runId]);

  const endpoint = usedUrl || (API_ORIGIN ? API_ORIGIN + '/health' : '/health');
  const label = phase === 'ok' ? 'Healthy' : phase === 'error' ? 'Unreachable' : phase === 'waking' ? 'Waking up' : 'Checking';
  const busy = phase === 'checking' || phase === 'waking';

  return (
    <section className="status-page">
      <div className="status-card">
        <div className="status-head">
          <h1 className="status-title">System status</h1>
          <span className={'status-pill is-' + phase}>{label}</span>
        </div>

        <p className="status-note">
          {phase === 'ok' && 'All systems responding normally.'}
          {phase === 'checking' && 'Contacting the API…'}
          {phase === 'waking' && 'The server was idle and is starting up. This can take up to a minute — retrying automatically.'}
          {phase === 'error' && 'The API did not respond after several attempts. Check your connection, then retry.'}
        </p>

        <dl className="status-grid">
          <div><dt>Endpoint</dt><dd className="mono">{endpoint}</dd></div>
          <div><dt>API</dt><dd>{payload?.status ?? (busy ? 'waiting…' : 'no response')}</dd></div>
          <div><dt>Database</dt><dd>{payload?.db ?? '—'}</dd></div>
          <div><dt>Reported at</dt><dd>{payload?.timestamp ?? '—'}</dd></div>
        </dl>

        <div className="status-actions">
          <button type="button" className="btn btn-primary" onClick={() => setRunId((n) => n + 1)}>
            Retry now
          </button>
          {busy && <span className="status-attempt">Attempt {attempt} of {MAX_ATTEMPTS}</span>}
        </div>
      </div>
    </section>
  );
}