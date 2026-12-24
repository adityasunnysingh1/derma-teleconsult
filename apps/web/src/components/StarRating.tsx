import { useState } from 'react';

interface StarRatingProps {
  value: number;
  onChange?: (v: number) => void;
  readOnly?: boolean;
  size?: 'sm' | 'lg';
}

export function StarRating({ value, onChange, readOnly = false, size = 'lg' }: StarRatingProps) {
  const [hover, setHover] = useState(0);
  const shown = hover || value;
  return (
    <div className={`stars stars-${size}`} role={readOnly ? 'img' : 'radiogroup'} aria-label={`${value} of 5 stars`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          className={`star ${n <= shown ? 'on' : ''}`}
          disabled={readOnly}
          aria-label={`${n} star${n > 1 ? 's' : ''}`}
          aria-checked={readOnly ? undefined : n === value}
          role={readOnly ? undefined : 'radio'}
          onMouseEnter={() => !readOnly && setHover(n)}
          onMouseLeave={() => !readOnly && setHover(0)}
          onClick={() => onChange?.(n)}
        >
          ★
        </button>
      ))}
    </div>
  );
}
