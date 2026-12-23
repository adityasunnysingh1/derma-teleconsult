import { useQuery } from '@tanstack/react-query';

interface HealthState {
  raw: string;
}

async function fetchHealth(): Promise<HealthState> {
  const res = await fetch('/health');
  const raw = await res.text();
  if (!res.ok) throw new Error(`API unhealthy (${res.status})`);
  return { raw };
}

export default function HealthPage() {
  const query = useQuery({ queryKey: ['health'], queryFn: fetchHealth, refetchInterval: 30_000 });

  return (
    <section className="card">
      <h2>System status</h2>
      {query.isPending && <div className="skeleton" aria-busy="true" />}
      {query.isError && <p className="error">API unreachable - start it with pnpm dev.</p>}
      {query.data && (
        <>
          <p className="ok">API reachable through the dev proxy.</p>
          <pre>{query.data.raw}</pre>
        </>
      )}
    </section>
  );
}
