import type { ButtonHTMLAttributes, ReactNode } from 'react';

export function Spinner({ label = 'Loading' }: { label?: string }) {
  return <span className="spinner" role="status" aria-label={label} />;
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'ghost' | 'soft';
  loading?: boolean;
}

export function Button({ variant = 'primary', loading = false, disabled, children, className, ...rest }: ButtonProps) {
  const cls = ['btn', `btn-${variant}`, className ?? ''].filter(Boolean).join(' ');
  return (
    <button className={cls} disabled={disabled || loading} {...rest}>
      {loading && <Spinner label="" />}
      <span>{children}</span>
    </button>
  );
}

export function EmptyState({ emoji, title, note, action }: { emoji: string; title: string; note: string; action?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-emoji" aria-hidden="true">{emoji}</div>
      <h3>{title}</h3>
      <p className="muted">{note}</p>
      {action}
    </div>
  );
}
