import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchSlots } from '../lib/booking-api';
import type { SlotItem } from '../lib/booking-api';
import { formatIstTime, upcomingIstDates, weekdayLabel } from '../lib/booking-format';

interface SlotPickerProps {
  doctorId: string;
  onSelect: (slot: SlotItem) => void;
  disabled?: boolean;
}

export function SlotPicker({ doctorId, onSelect, disabled = false }: SlotPickerProps) {
  const dates = useMemo(() => upcomingIstDates(14), []);
  const [selected, setSelected] = useState<string>(dates[0] ?? '');

  const q = useQuery({
    queryKey: ['slots', doctorId, selected],
    queryFn: ({ signal }) => fetchSlots(doctorId, selected, signal),
    enabled: !!selected,
    staleTime: 30_000,
  });

  const day = q.data?.days.find((d) => d.date === selected);
  const nowMs = Date.now();

  return (
    <div className="slot-picker">
      <div className="date-strip" role="tablist" aria-label="Choose a date">
        {dates.map((d) => {
          const l = weekdayLabel(d);
          const active = d === selected;
          return (
            <button
              key={d}
              role="tab"
              aria-selected={active}
              className={`date-chip ${active ? 'active' : ''}`}
              onClick={() => setSelected(d)}
            >
              <span className="dc-dow">{l.dow}</span>
              <span className="dc-dom">{l.dom}</span>
              <span className="dc-mon">{l.mon}</span>
            </button>
          );
        })}
      </div>

      {q.isPending && (
        <div className="slot-grid">
          {Array.from({ length: 8 }).map((_, i) => (<div key={i} className="skeleton-slot" />))}
        </div>
      )}

      {q.isError && <p className="error">Could not load slots. Try another date.</p>}

      {day && day.slots.length === 0 && (
        <div className="slot-empty">
          <span className="empty-emoji" aria-hidden="true">🗓️</span>
          <p>No open slots on {selected}. Pick another day.</p>
        </div>
      )}

      {day && day.slots.length > 0 && (
        <div className="slot-grid">
          {day.slots.map((s) => {
            const past = Date.parse(s.startsAt) <= nowMs;
            const usable = s.available && !past && !disabled;
            return (
              <button
                key={s.startsAt}
                className={`slot ${usable ? '' : 'taken'}`}
                disabled={!usable}
                onClick={() => onSelect(s)}
                title={usable ? 'Reserve this slot' : (past ? 'In the past' : 'Already taken')}
              >
                {formatIstTime(s.startsAt)}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
