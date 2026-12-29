import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type { DiscoveryQuery } from '@derma/contracts';
import { searchDoctors } from '../lib/auth-api';
import type { DoctorCard as DoctorCardData } from '../lib/auth-api';
import { useDebounce } from '../lib/useDebounce';
import { Button, EmptyState } from '../components/ui';
import { StatCard } from '../components/premium';

function formatFee(paise: number): string {
  return `₹${(paise / 100).toFixed(0)}`;
}

function DoctorCard({ doctor }: { doctor: DoctorCardData }) {
  const navigate = useNavigate();
  const chatFee = doctor.fees.find((f) => f.mode === 'CHAT');
  const videoFee = doctor.fees.find((f) => f.mode === 'VIDEO');
  const bookMode = chatFee ? 'CHAT' : videoFee ? 'VIDEO' : 'CHAT';

  return (
    <div className="doctor-card">
      <div className="doctor-header">
        <h3>{doctor.name}</h3>
        {doctor.ratingAvg !== null && doctor.ratingCount > 0 && (
          <span className="rating">
            <span className="star" aria-hidden="true">★</span>
            <span>{doctor.ratingAvg.toFixed(1)}</span>
            <span className="muted">({doctor.ratingCount})</span>
          </span>
        )}
      </div>
      <p className="specialization">{doctor.specialization}</p>
      <div className="doctor-meta">
        <span>{doctor.experienceYears}+ yrs</span>
        <span>•</span>
        <span>{doctor.languages.slice(0, 3).join(', ')}</span>
      </div>
      <div className="doctor-fees">
        {doctor.isAccepting && <span className="fee-tag">✓ Accepting</span>}
        {chatFee && <span className="fee-tag">Chat {formatFee(chatFee.amountPaise)}</span>}
        {videoFee && <span className="fee-tag">Video {formatFee(videoFee.amountPaise)}</span>}
      </div>
      <Button
        variant="primary"
        className="book-btn"
        onClick={() => navigate(`/book?doctor=${encodeURIComponent(doctor.id)}&mode=${bookMode}`, { state: { doctor } })}
      >
        Book consultation
      </Button>
    </div>
  );
}

function FilterChips({ filters, onToggle }: { filters: DiscoveryQuery; onToggle: (key: string, value: string) => void }) {
  const modeFilters = [
    { label: 'Chat', value: 'CHAT' },
    { label: 'Video', value: 'VIDEO' },
    { label: 'Follow-up', value: 'FOLLOW_UP' },
  ];
  const sortOptions = [
    { label: 'Experience', value: 'experience' },
    { label: 'Rating', value: 'rating' },
    { label: 'Name', value: 'name' },
  ];

  return (
    <div className="filter-row">
      <div className="chip-group">
        <span className="chip-label">Mode:</span>
        {modeFilters.map((f) => (
          <button
            key={f.value}
            className={`chip ${filters.mode === f.value ? 'active' : ''}`}
            onClick={() => onToggle('mode', filters.mode === f.value ? '' : f.value)}
          >
            {f.label}
          </button>
        ))}
      </div>
      <div className="chip-group">
        <span className="chip-label">Sort:</span>
        {sortOptions.map((s) => (
          <button
            key={s.value}
            className={`chip ${filters.sort === s.value ? 'active' : ''}`}
            onClick={() => onToggle('sort', s.value)}
          >
            {s.label}
          </button>
        ))}
      </div>
      <label className="chip-group accepting-filter">
        <input
          type="checkbox"
          checked={filters.isAccepting === true}
          onChange={(e) => onToggle('isAccepting', e.target.checked ? 'true' : '')}
        />
        <span>Accepting patients</span>
      </label>
    </div>
  );
}

function Pagination({ page, total, pageSize, onChange }: { page: number; total: number; pageSize: number; onChange: (p: number) => void }) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="pagination">
      <button className="btn btn-ghost" disabled={page <= 1} onClick={() => onChange(page - 1)}>← Prev</button>
      <span className="page-info">Page {page} of {totalPages} ({total} doctors)</span>
      <button className="btn btn-ghost" disabled={page >= totalPages} onClick={() => onChange(page + 1)}>Next →</button>
    </div>
  );
}

export default function DiscoveryPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [searchText, setSearchText] = useState(searchParams.get('q') ?? '');
  const debouncedSearch = useDebounce(searchText, 350);

  const filters: DiscoveryQuery = {
    q: debouncedSearch || undefined,
    mode: (searchParams.get('mode') as DiscoveryQuery['mode']) || undefined,
    sort: (searchParams.get('sort') as DiscoveryQuery['sort']) || 'experience',
    isAccepting: searchParams.get('isAccepting') === 'true' ? true : undefined,
    page: Number(searchParams.get('page') ?? 1),
    pageSize: 12,
  };

  const query = useQuery({
    queryKey: ['discovery', filters],
    queryFn: ({ signal }) => searchDoctors(filters, signal),
    placeholderData: (prev) => prev,
    staleTime: 60_000,
  });

  const updateParam = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== 'page') next.delete('page');
    setSearchParams(next);
  };

  useEffect(() => {
    const currentQ = searchParams.get('q') ?? '';
    if (debouncedSearch === currentQ) return;
    const next = new URLSearchParams(searchParams);
    if (debouncedSearch) next.set('q', debouncedSearch);
    else next.delete('q');
    next.delete('page');
    setSearchParams(next, { replace: true });
  }, [debouncedSearch, searchParams, setSearchParams]);

  return (
    <div className="discovery-wrap">
      <div className="discovery-header card">
        <h1>Find your dermatologist</h1>
        <p className="muted">Licensed dermatologists, matched to your concern and schedule.</p>
        <input
          className="search-input"
          type="text"
          placeholder="Search by name, specialization, or condition..."
          value={searchText}
          onChange={(e) => setSearchText(e.target.value)}
        />
        <FilterChips filters={filters} onToggle={updateParam} />
      </div>

      {query.data && (<div className="px-stats"><StatCard label="Doctors found" value={query.data?.total ?? 0} tone="accent" hint="matching your filters" /><StatCard label="Page" value={filters.page + " / " + Math.ceil((query.data?.total ?? 0) / filters.pageSize)} hint={filters.pageSize + " per page"} /></div>)}
      {query.isPending && (
        <div className="doctor-grid">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="px-skel px-skel-card" />
          ))}
        </div>
      )}

      {query.isError && (
        <div className="card">
          <EmptyState emoji="⚠️" title="Couldn't load doctors" note="Check your connection and try again." />
        </div>
      )}

      {query.data && query.data.items.length === 0 && (
        <div className="card">
          <EmptyState emoji="🔍" title="No doctors found" note="Try adjusting your filters or search terms." />
        </div>
      )}

      {query.data && query.data.items.length > 0 && (
        <>
          <div className="doctor-grid">
            {query.data.items.map((doctor) => (
              <DoctorCard key={doctor.id} doctor={doctor} />
            ))}
          </div>
          <Pagination
            page={filters.page}
            total={query.data.total}
            pageSize={filters.pageSize}
            onChange={(p) => updateParam('page', String(p))}
          />
        </>
      )}
    </div>
  );
}
