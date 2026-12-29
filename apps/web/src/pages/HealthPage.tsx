import { useEffect, useState } from 'react';
import { API_ORIGIN } from '../lib/api';

interface HealthPayload { status?: string; db?: string; timestamp?: string; }

export default function HealthPage() {
  const [state, setState] = useState<'loading' | 'ok' | 'error'>('loading');
  const [message, setMessage] = useState('Checking API...');
  const [details, setDetails] = useState('');
  const [usedUrl, setUsedUrl] = useState('');

  useEffect(() => {
    let cancelled = false;
    const candidates: string[] = API_ORIGIN
      ? [API_ORIGIN + '/health']
      : ['/health', 'http://localhost:3000/health'];

    async function tryOne(url: string): Promise<boolean> {
      const res = await fetch(url, { method: 'GET' });
      const text = await res.text();
      if (cancelled) return false;
      if (!res.ok) {
        setUsedUrl(url); setState('error');
        setMessage('API responded with HTTP ' + res.status);
        setDetails(text.slice(0, 700)); return false;
      }
      let payload: HealthPayload | null = null;
      try { payload = JSON.parse(text) as HealthPayload; } catch { /* payload stays null */ }
      if (!payload) {
        setUsedUrl(url); setState('error');
        setMessage('API returned non-JSON (likely served the SPA shell)');
        setDetails(text.slice(0, 700)); return false;
      }
      setUsedUrl(url); setState('ok');
      setMessage('API reachable: ' + (payload.status ?? 'ok'));
      setDetails('db=' + (payload.db ?? 'unknown') + '   time=' + (payload.timestamp ?? ''));
      return true;
    }
    async function check() {
      for (const url of candidates) {
        try { if (await tryOne(url)) return; }
        catch (e) {
          if (cancelled) return;
          setUsedUrl(url); setState('error');
          setMessage('Cannot reach API at ' + url);
          setDetails(e instanceof Error ? e.message : String(e));
        }
      }
    }
    void check();
    return () => { cancelled = true; };
  }, []);

  const ok = state === 'ok';
  return (
    <section className="health-shell" style={{ maxWidth: 520, margin: '14px auto', padding: 16, background: '#fff', border: '1px solid #eceef3', borderRadius: 14, fontFamily: "'Poppins',sans-serif" }}>
      <h1 style={{ fontSize: 17, fontWeight: 600, margin: '0 0 8px', color: '#272b41' }}>System status</h1>
      <p style={{ fontSize: 14, fontWeight: 600, margin: '0 0 4px', color: ok ? '#16a34a' : '#272b41' }}>{message}</p>
      <p style={{ fontSize: 12, color: '#6b7280', margin: '0 0 10px' }}>Endpoint: {usedUrl || 'checking...'}</p>
      {ok ? <p style={{ fontSize: 13, color: '#16a34a', margin: '0 0 10px', fontWeight: 600 }}>Healthy.</p> : null}
      {details ? (
        <pre style={{ whiteSpace: 'pre-wrap', background: '#f7f8fb', border: '1px solid #eceef3', padding: 10, borderRadius: 10, maxHeight: 180, overflow: 'auto', fontSize: 12, color: '#374151', margin: 0 }}>{details}</pre>
      ) : null}
    </section>
  );
}