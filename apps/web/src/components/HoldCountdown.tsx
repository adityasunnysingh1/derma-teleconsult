import { useEffect, useState } from 'react';
import { countdownMs, formatCountdown, HOLD_TTL_MS } from '../lib/booking-format';

interface HoldCountdownProps { expiresAtMs: number; onExpire: () => void }

export function HoldCountdown({ expiresAtMs, onExpire }: HoldCountdownProps) {
  const [remaining, setRemaining] = useState(() => countdownMs(expiresAtMs));

  useEffect(() => {
    setRemaining(countdownMs(expiresAtMs));
    const id = window.setInterval(() => {
      const r = countdownMs(expiresAtMs);
      setRemaining(r);
      if (r <= 0) { window.clearInterval(id); onExpire(); }
    }, 1000);
    return () => window.clearInterval(id);
  }, [expiresAtMs, onExpire]);

  const frac = Math.min(1, Math.max(0, remaining / HOLD_TTL_MS));
  const danger = remaining <= 120_000;
  const deg = Math.round(frac * 360);

  return (
    <div className={`ring ${danger ? 'ring-danger' : ''}`} role="timer" aria-label="Time left to pay">
      <div className="ring-track" style={{ background: `conic-gradient(var(--ring-color) ${deg}deg, #e6eaf0 ${deg}deg)` }}>
        <div className="ring-inner">
          <span className="ring-time">{formatCountdown(remaining)}</span>
          <span className="ring-label">to pay</span>
        </div>
      </div>
    </div>
  );
}
