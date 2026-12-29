import type { ReactNode } from 'react';

export function PageHeader({ eyebrow, title, note, actions }: {
  eyebrow?: string; title: string; note?: string; actions?: ReactNode;
}) {
  return (
    <header className="px-header">
      <div>
        {eyebrow ? <p className="px-eyebrow">{eyebrow}</p> : null}
        <h1 className="px-title">{title}</h1>
        {note ? <p className="px-note">{note}</p> : null}
      </div>
      {actions ? <div className="px-actions">{actions}</div> : null}
    </header>
  );
}

export function StatCard({ label, value, hint, tone = 'default' }: {
  label: string; value: ReactNode; hint?: string; tone?: 'default' | 'accent' | 'success' | 'warn' | 'danger';
}) {
  return (
    <div className={'px-stat px-stat-' + tone}>
      <span className="px-stat-label">{label}</span>
      <span className="px-stat-value">{value}</span>
      {hint ? <span className="px-stat-hint">{hint}</span> : null}
    </div>
  );
}

export function Section({ title, note, actions, children }: {
  title: string; note?: string; actions?: ReactNode; children: ReactNode;
}) {
  return (
    <section className="px-section">
      <div className="px-section-head">
        <div>
          <h2 className="px-section-title">{title}</h2>
          {note ? <p className="px-section-note">{note}</p> : null}
        </div>
        {actions ? <div className="px-actions">{actions}</div> : null}
      </div>
      {children}
    </section>
  );
}

export function Skeleton({ h = 12, w, className }: { h?: number; w?: string; className?: string }) {
  const cls = ['px-skel', className ?? ''].filter(Boolean).join(' ');
  return <div className={cls} style={{ height: h, width: w }} aria-hidden="true" />;
}

export function SkeletonRows({ rows = 3 }: { rows?: number }) {
  return (
    <div aria-hidden="true">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="px-skel px-skel-line px-w80" />
      ))}
    </div>
  );
}