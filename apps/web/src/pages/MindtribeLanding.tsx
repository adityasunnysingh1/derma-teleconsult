import { useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type { DiscoveryQuery } from '@derma/contracts';
import { searchDoctors } from '../lib/auth-api';
import type { DoctorCard as DoctorCardData } from '../lib/auth-api';
import { useDebounce } from '../lib/useDebounce';
import { EmptyState } from '../components/ui';

const ICONS: Record<string, ReactNode> = {
  sparkles: <><path d="M12 4l1.6 4.4L18 10l-4.4 1.6L12 16l-1.6-4.4L6 10l4.4-1.6z"/><path d="M18.5 14l.6 1.6 1.6.6-1.6.6-.6 1.6-.6-1.6-1.6-.6 1.6-.6z"/></>,
  shield: <><path d="M12 3l7 3v5c0 4.5-3 7.6-7 9-4-1.4-7-4.5-7-9V6z"/><path d="M9 12l2 2 4-4"/></>,
  chat: <path d="M4 5h16v10H9l-4 4z"/>,
  lock: <><path d="M7.5 10V8a4.5 4.5 0 0 1 9 0v2"/><rect x="5" y="10" width="14" height="9" rx="2"/></>,
  bell: <><path d="M6 16v-5a6 6 0 0 1 12 0v5l1.5 2H4.5z"/><path d="M10 20a2 2 0 0 0 4 0"/></>,
  search: <><circle cx="11" cy="11" r="6.5"/><path d="M20 20l-3.6-3.6"/></>,
  spot: <><circle cx="12" cy="12" r="7.5"/><circle cx="14.5" cy="10" r="1.3"/></>,
  hair: <><path d="M7 4c2 3 2 5 0 8s-2 5 0 8"/><path d="M12 4c2 3 2 5 0 8s-2 5 0 8"/><path d="M17 4c2 3 2 5 0 8s-2 5 0 8"/></>,
  layers: <><path d="M12 4l8 4-8 4-8-4z"/><path d="M4 12l8 4 8-4"/><path d="M4 16l8 4 8-4"/></>,
  contrast: <><circle cx="12" cy="12" r="8"/><path d="M12 4v16"/><path d="M12 4a8 8 0 0 1 0 16"/></>,
  hourglass: <path d="M7 4h10v3l-5 5 5 5v3H7v-3l5-5-5-5z"/>,
  bolt: <path d="M13 3L5 13h6l-2 8 8-10h-6z"/>,
  droplet: <path d="M12 4c4 5 6 7 6 10a6 6 0 0 1-12 0c0-3 2-5 6-10z"/>,
  clipboard: <><rect x="6" y="4" width="12" height="16" rx="2"/><path d="M9 4h6v2H9z"/><path d="M9 11h6"/><path d="M9 15h4"/></>,
  pill: <><path d="M8.5 15.5l7-7a3.5 3.5 0 0 1 5 5l-7 7a3.5 3.5 0 0 1-5-5z"/><path d="M12 12l2 2"/></>,
  camera: <><rect x="4" y="8" width="14" height="11" rx="2"/><path d="M8 8l1.4-2h3.2L14 8"/><circle cx="11" cy="13.5" r="2.3"/></>,
  phone: <path d="M6.5 4C5.7 4 5 4.7 5 5.5 5 12.5 11.5 19 18.5 19c.8 0 1.5-.7 1.5-1.5v-2.6l-3.4-1.4-1.6 1.6c-1.8-.9-3.7-2.8-4.6-4.6l1.6-1.6L10.6 4z"/>,
  mail: <><rect x="4" y="6" width="16" height="12" rx="2"/><path d="M4.5 7l7.5 5.5L19.5 7"/></>,
  clock: <><circle cx="12" cy="12" r="8"/><path d="M12 8v4.2l2.8 1.8"/></>,
  check: <path d="M5 12.5l4 4 10-10"/>,
  x: <><path d="M6 6l12 12"/><path d="M18 6L6 18"/></>,
  star: <path d="M12 3.6l2.5 5.1 5.6.8-4.05 3.95.95 5.6L12 16.9 6.95 19.75l.95-5.6L3.85 10.2l5.6-.8z"/>,
  facebook: <path d="M13.5 21v-7h2.4l.5-3h-2.9V9c0-.85.3-1.4 1.5-1.4h1.5V5.05C16.4 5 15.5 5 14.5 5 12.2 5 10.7 6.3 10.7 8.7V11H8.3v3h2.4v7z"/>,
  twitter: <><path d="M5 5l14 14"/><path d="M19 5L5 19"/></>,
  instagram: <><rect x="4.5" y="4.5" width="15" height="15" rx="4"/><circle cx="12" cy="12" r="3.4"/><circle cx="17" cy="7" r=".6"/></>,
  whatsapp: <><path d="M5 19l1.3-3.6A7.5 7.5 0 1 1 9 18.4z"/><path d="M9.2 9.4c-.3.6-.2 1.6.6 2.6.9 1 1.9 1.4 2.5 1.2.3-.1.5-.5.5-.8l-1.2-.7-.7.5c-.6-.3-1.2-.9-1.5-1.5l.5-.7-.7-1.2c-.3 0-.6.2-.8.6z"/></>,
};
function Ic({ n, filled }: { n: string; filled?: boolean }) {
  const node = ICONS[n];
  if (!node) return null;
  return <svg viewBox="0 0 24 24" className="mt-ic" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{node}</svg>;
}
function Stars({ n }: { n: number }) {
  const full = Math.max(0, Math.min(5, Math.round(n)));
  return <span className="mt-stars">{[0,1,2,3,4].map(i => <Ic key={i} n="star" filled={i < full} />)}</span>;
}
function formatFee(paise: number): string {
  return `\u20B9${(paise / 100).toFixed(0)}`;
}

// Proven CTA target, copied from DiscoveryPage (no invented profile route).
function MtDoctorCard({ doctor }: { doctor: DoctorCardData }) {
  const navigate = useNavigate();
  const chatFee = doctor.fees.find((f) => f.mode === 'CHAT');
  const videoFee = doctor.fees.find((f) => f.mode === 'VIDEO');
  const bookMode = chatFee ? 'CHAT' : videoFee ? 'VIDEO' : 'CHAT';
  const initials = doctor.name.replace(/^Dr\.?\s+/i, '').split(/\s+/).filter(Boolean).slice(-2).map((w) => w[0]).join('').toUpperCase();
  return (
    <article className="mt-doc-card">
      <div className="mt-doc-media">{initials}</div>
      <div className="mt-doc-body">
        <div className="mt-doc-name">{doctor.name}</div>
        <div className="mt-doc-spec">{doctor.specialization}</div>
        <div className="mt-doc-meta">
          <span className="mt-tag">{doctor.experienceYears}+ yrs</span>
          {chatFee && <span className="mt-tag">Chat {formatFee(chatFee.amountPaise)}</span>}
          {videoFee && <span className="mt-tag">Video {formatFee(videoFee.amountPaise)}</span>}
        </div>
        {doctor.ratingAvg !== null && doctor.ratingCount > 0 && (
          <div className="mt-rating"><Stars n={doctor.ratingAvg} /><span className="mt-count">{doctor.ratingAvg.toFixed(1)} ({doctor.ratingCount})</span></div>
        )}
        {doctor.isAccepting ? <span className="mt-accept">Accepting patients</span> : <span className="mt-unavail">Currently unavailable</span>}
      </div>
      <div className="mt-doc-foot">
        <button className="mt-btn mt-btn-primary" type="button" onClick={() => navigate(`/book?doctor=${encodeURIComponent(doctor.id)}&mode=${bookMode}`, { state: { doctor } })}>Book consultation</button>
      </div>
    </article>
  );
}

interface Testi { id: string; name: string; role: string; text: string; rating: number; }
interface Item { id: string; title: string; icon: string; }
interface Feature { id: string; title: string; desc: string; icon: string; }
interface Faq { id: string; q: string; a: string; }

// Static marketing content (no proven public endpoint for these; doctors are live below).
const TESTIS: Testi[] = [
  { id: 't1', name: 'Sneha K.', role: 'Patient', text: 'Booked a chat consult in minutes and got a clear prescription the same day. Calm, professional, fast.', rating: 5 },
  { id: 't2', name: 'Dev P.', role: 'Patient', text: 'The follow-up reminders actually worked. My dermatologist reviewed my photos and adjusted the plan without a second visit.', rating: 5 },
  { id: 't3', name: 'Ritu S.', role: 'Patient', text: 'Searching by specialization saved me. Found a pediatric derm quickly and the video session was smooth on mobile.', rating: 4 },
];
const CATS: Item[] = [
  { id: 'c1', title: 'Acne & Pimples', icon: 'spot' }, { id: 'c2', title: 'Hair Fall', icon: 'hair' },
  { id: 'c3', title: 'Eczema & Psoriasis', icon: 'layers' }, { id: 'c4', title: 'Pigmentation', icon: 'contrast' },
  { id: 'c5', title: 'Anti-Aging', icon: 'hourglass' }, { id: 'c6', title: 'Laser Therapy', icon: 'bolt' },
];
const FEATURES: Feature[] = [
  { id: 'f1', title: 'Verified Specialists', desc: 'License-checked and rated by real patients before they appear.', icon: 'shield' },
  { id: 'f2', title: 'Chat, Video & Follow-up', desc: 'Pick the mode that fits your concern and schedule.', icon: 'chat' },
  { id: 'f3', title: 'Secure Records', desc: 'Prescriptions, photos and chats stay private and audit-guarded.', icon: 'lock' },
  { id: 'f4', title: 'Timely Reminders', desc: 'Automated nudges keep appointments from slipping.', icon: 'bell' },
];
const FAQS: Faq[] = [
  { id: 'q1', q: 'What is chat-based dermatology consult? Is it effective?', a: 'For many conditions (acne, mild eczema, hair fall) a photo-assisted chat consult is as effective as an in-person visit. Your doctor can request clearer images mid-chat if needed.' },
  { id: 'q2', q: 'Can I contact my doctor between sessions?', a: 'Yes. Active consultations keep a secure chat open so you can share progress photos or ask follow-up questions without booking a fresh appointment.' },
  { id: 'q3', q: 'How do I book a follow-up?', a: 'After a consultation completes, a follow-up slot is offered directly on the case. Reminders are sent automatically before each scheduled step.' },
  { id: 'q4', q: 'Is my data private?', a: 'Assessment images, prescriptions and messages are access-guarded and audit-logged. Only you and your treating doctor can view medical content.' },
];
const FREE: Item[] = [
  { id: 's1', title: 'Skin Type Assessment', icon: 'droplet' }, { id: 's2', title: 'Routine Builder', icon: 'clipboard' },
  { id: 's3', title: 'Medication Reminders', icon: 'pill' }, { id: 's4', title: 'Progress Photo Log', icon: 'camera' },
];
const MODES = ['All','Chat','Video','Follow-up'];
const SORTS = ['Experience','Rating','Name'];
// Display label -> real DiscoveryQuery enum value (copied from DiscoveryPage FilterChips).
const MODE_VALUE: Record<string, DiscoveryQuery['mode']> = { All: undefined, Chat: 'CHAT', Video: 'VIDEO', 'Follow-up': 'FOLLOW_UP' };
const SORT_VALUE: Record<string, DiscoveryQuery['sort']> = { Experience: 'experience', Rating: 'rating', Name: 'name' };

export default function MindtribeLanding() {
  const [searchText, setSearchText] = useState('');
  const debouncedSearch = useDebounce(searchText, 350);
  const [mode, setMode] = useState('All');
  const [sort, setSort] = useState('Experience');
  const [acceptingOnly, setAcceptingOnly] = useState(false);

  const filters: DiscoveryQuery = {
    q: debouncedSearch.trim() || undefined,
    mode: MODE_VALUE[mode],
    sort: SORT_VALUE[sort] ?? 'experience',
    isAccepting: acceptingOnly ? true : undefined,
    page: 1,
    pageSize: 12,
  };

  const doctorsQ = useQuery({
    queryKey: ['discovery', filters],
    queryFn: ({ signal }) => searchDoctors(filters, signal),
    placeholderData: (prev) => prev,
    staleTime: 60_000,
  });

  return (
    <div className="mt-root">
      <section className="mt-hero">
        <div className="mt-container">
          <div className="mt-hero-inner">
            <h1 className="mt-hero-title">Find India&apos;s Best Dermatologists</h1>
            <p className="mt-hero-sub">Unmatched expertise awaits you. Chat, video or follow-up, booked in minutes.</p>
          </div>
          <div className="mt-hero-search">
            <div className="mt-field" style={{ flex:'2 1 220px' }}>
              <label>Search</label>
              <input className="mt-input" placeholder="Name or specialization" value={searchText} onChange={e => setSearchText(e.target.value)} />
            </div>
            <div className="mt-field">
              <label>Mode</label>
              <select className="mt-select" value={mode} onChange={e => setMode(e.target.value)}>
                {MODES.map(m => <option key={m} value={m}>{m}</option>)}
              </select>
            </div>
            <div className="mt-field">
              <label>Sort by</label>
              <select className="mt-select" value={sort} onChange={e => setSort(e.target.value)}>
                {SORTS.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            <button className="mt-btn mt-btn-accent" type="button" onClick={() => document.getElementById('doctors')?.scrollIntoView({ behavior: 'smooth' })}><Ic n="search" />Find Doctors</button>
          </div>
          <div className="mt-chips">
            <span className={'mt-chip' + (acceptingOnly ? ' is-on' : '')} onClick={() => setAcceptingOnly(v => !v)}>Accepting patients</span>
          </div>
        </div>
      </section>

      <section className="mt-section" id="why">
        <div className="mt-container">
          <div className="mt-comp-header"><h2 className="mt-comp-title">Why Derma?</h2><p className="mt-comp-sub">Care that fits your schedule, with specialists you can trust.</p></div>
          <div className="mt-grid tight">
            {FEATURES.map(f => (
              <div className="mt-feature" key={f.id}>
                <div className="mt-feature-icon"><Ic n={f.icon} /></div>
                <h4>{f.title}</h4><p>{f.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="mt-section alt" id="doctors">
        <div className="mt-container">
          <div className="mt-comp-header"><h2 className="mt-comp-title">Our Showcased Dermatologists</h2><p className="mt-comp-sub">Meet our talented team of specialists.</p></div>
          {doctorsQ.isPending && (
            <div className="mt-grid">
              {Array.from({ length: 6 }).map((_, i) => (
                <div className="mt-doc-card mt-skel" key={i} aria-hidden="true">
                  <div className="mt-doc-media" />
                  <div className="mt-doc-body"><div className="mt-skel-line w60" /><div className="mt-skel-line w40" /><div className="mt-skel-line w80" /></div>
                </div>
              ))}
            </div>
          )}
          {doctorsQ.isError && (
            <EmptyState emoji={"\u26A0\uFE0F"} title="Couldn't load specialists" note="Check your connection and try again." />
          )}
          {doctorsQ.data && doctorsQ.data.items.length === 0 && (
            <EmptyState emoji={"\uD83D\uDD0D"} title="No specialists found" note="Try adjusting your search or filters." />
          )}
          {doctorsQ.data && doctorsQ.data.items.length > 0 && (
            <div className="mt-grid">
              {doctorsQ.data.items.map((doctor) => (<MtDoctorCard key={doctor.id} doctor={doctor} />))}
            </div>
          )}
        </div>
      </section>

      <section className="mt-section" id="categories">
        <div className="mt-container">
          <div className="mt-comp-header"><h2 className="mt-comp-title">Frequently Booked Concerns</h2><p className="mt-comp-sub">Jump straight to the speciality you need.</p></div>
          <div className="mt-grid tight">
            {CATS.map(c => (
              <Link className="mt-cat-card" to={`/discovery?q=${encodeURIComponent(c.title)}`} key={c.id}>
                <div className="mt-cat-icon"><Ic n={c.icon} /></div><h5>{c.title}</h5>
              </Link>
            ))}
          </div>
        </div>
      </section>

      <section className="mt-section alt">
        <div className="mt-container">
          <div className="mt-comp-header"><h2 className="mt-comp-title">Derma vs. Others</h2></div>
          <table className="mt-versus">
            <thead><tr><th>Feature</th><th>Derma</th><th>Typical Clinics</th></tr></thead>
            <tbody>
              <tr><td>Chat / Video / Follow-up modes</td><td className="mt-yes"><Ic n="check" />Included</td><td className="mt-no"><Ic n="x" />In-person only</td></tr>
              <tr><td>Verified &amp; rated specialists</td><td className="mt-yes"><Ic n="check" />Yes</td><td>Varies</td></tr>
              <tr><td>Secure, audit-logged records</td><td className="mt-yes"><Ic n="check" />Yes</td><td className="mt-no"><Ic n="x" />Rarely</td></tr>
              <tr><td>Automated reminders</td><td className="mt-yes"><Ic n="check" />Yes</td><td className="mt-no"><Ic n="x" />Manual</td></tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="mt-section" id="faq">
        <div className="mt-container">
          <div className="mt-comp-header"><h2 className="mt-comp-title">Got Any Query?</h2></div>
          <div className="mt-faq">
            {FAQS.map(f => (
              <details key={f.id}><summary>{f.q}</summary><div className="mt-faq-a">{f.a}</div></details>
            ))}
          </div>
        </div>
      </section>

      <section className="mt-section alt" id="feedback">
        <div className="mt-container">
          <div className="mt-comp-header"><h2 className="mt-comp-title">Feedback Showcase</h2></div>
          <div className="mt-grid">
            {TESTIS.map(t => (
              <div className="mt-testi" key={t.id}>
                <Stars n={t.rating} />
                <p className="mt-testi-text">&ldquo;{t.text}&rdquo;</p>
                <div className="mt-testi-author">
                  <div className="mt-testi-avatar">{t.name[0]}</div>
                  <div><div className="mt-testi-name">{t.name}</div><div className="mt-testi-role">{t.role}</div></div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="mt-cta">
        <div className="mt-container">
          <h2>Book an Introductory Consultation</h2>
          <p>Start with a focused first session and get a clear plan today.</p>
          <Link className="mt-btn mt-btn-light mt-btn-rounded" to="/discovery">Book Introductory Session</Link>
        </div>
      </section>

      <section className="mt-section">
        <div className="mt-container">
          <div className="mt-comp-header"><h2 className="mt-comp-title">Additional Free Services</h2></div>
          <div className="mt-grid tight">
            {FREE.map(s => (
              <div className="mt-cat-card" key={s.id}><div className="mt-cat-icon"><Ic n={s.icon} /></div><h5>{s.title}</h5></div>
            ))}
          </div>
        </div>
      </section>

      <footer className="mt-footer">
        <div className="mt-container">
          <div className="mt-footer-top">
            <div className="mt-footer-about">
              <div className="mt-brand"><Ic n="sparkles" /> Derma</div>
              <p>Licensed dermatologists, on your schedule. Secure consultations, prescriptions and follow-ups in one place.</p>
            </div>
            <div><h4 className="mt-footer-title">For Clients</h4><ul className="mt-footer-links"><li><Link to="/discovery">Find a Doctor</Link></li><li><Link to="/me">My Care</Link></li><li><Link to="/follow-ups">Follow-ups</Link></li><li><Link to="/rx">Prescriptions</Link></li></ul></div>
            <div><h4 className="mt-footer-title">For Doctors</h4><ul className="mt-footer-links"><li><a href="/login">Register</a></li><li><a href="/login">Availability</a></li><li><Link to="/doctor/queue">Case Queue</Link></li><li><Link to="/doctor/settings">Settings</Link></li></ul></div>
            <div className="mt-footer-contact"><h4 className="mt-footer-title">Contact Us</h4><p><Ic n="phone" />+91 90000 00000</p><p><Ic n="mail" />care@derma.local</p><p><Ic n="clock" />Mon-Sat, 9am-8pm IST</p></div>
          </div>
          <div className="mt-footer-bottom">
            <p>&copy; {new Date().getFullYear()} Derma Teleconsult. All rights reserved. &middot; <a href="/login">Privacy</a> &middot; <a href="/login">Terms</a></p>
            <div className="mt-social"><a href="/login" aria-label="facebook"><Ic n="facebook" /></a><a href="/login" aria-label="twitter"><Ic n="twitter" /></a><a href="/login" aria-label="instagram"><Ic n="instagram" /></a><a href="/login" aria-label="whatsapp"><Ic n="whatsapp" /></a></div>
          </div>
        </div>
      </footer>
    </div>
  );
}