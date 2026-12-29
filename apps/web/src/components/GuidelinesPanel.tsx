import type { ReactNode } from 'react';

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function scalar(v: unknown): string | null {
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  return null;
}

function Node({ v, depth }: { v: unknown; depth: number }): ReactNode {
  const s = scalar(v);
  if (s !== null) return <span className="gl-text">{s}</span>;
  if (depth > 3) return null;
  if (Array.isArray(v)) {
    return (
      <ul className="gl-list">
        {v.map((item, i) => (
          <li key={i} className="gl-item"><Node v={item} depth={depth + 1} /></li>
        ))}
      </ul>
    );
  }
  if (isPlainObject(v)) {
    return (
      <dl className="gl-rows">
        {Object.entries(v).map(([k, val]) => (
          <div className="gl-row" key={k}>
            <dt className="gl-key">{k}</dt>
            <dd className="gl-val"><Node v={val} depth={depth + 1} /></dd>
          </div>
        ))}
      </dl>
    );
  }
  return null;
}

export function GuidelinesPanel({ data, loading, title = 'Photo guidance' }: {
  data: unknown; loading?: boolean; title?: string;
}) {
  if (loading) {
    return (
      <div className="gl-panel" aria-busy="true">
        <h3 className="gl-title">{title}</h3>
        <div className="px-skel px-skel-line px-w60" />
        <div className="px-skel px-skel-line px-w80" />
      </div>
    );
  }
  if (data == null) return null;
  return (
    <div className="gl-panel">
      <h3 className="gl-title">{title}</h3>
      <Node v={data} depth={0} />
    </div>
  );
}