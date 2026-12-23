import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Button, EmptyState } from '../components/ui';
import { fetchPrescription } from '../lib/care-api';
import { formatIstDateTime } from '../lib/booking-format';

export default function PrescriptionPage() {
  const [params] = useSearchParams();
  const id = params.get('p');

  const query = useQuery({
    queryKey: ['prescription', id],
    queryFn: ({ signal }) => fetchPrescription(id ?? '', signal),
    enabled: !!id,
    staleTime: 300_000,
  });

  if (!id) {
    return (
      <div className="card">
        <EmptyState emoji="📝" title="No prescription selected" note="Open a prescription from your inbox notification." />
      </div>
    );
  }

  if (query.isPending) return <div className="skeleton" style={{ height: 220 }} />;
  if (query.isError) {
    return (
      <div className="card">
        <EmptyState emoji="⚠️" title="Couldn’t open this prescription" note="It may belong to another consultation, or the link is stale." />
      </div>
    );
  }

  const rx = query.data;
  if (!rx) return null;

  return (
    <div className="rx-wrap">
      <div className="card rx-card">
        <div className="rx-head print-hide">
          <div>
            <h1>Prescription</h1>
            <p className="muted">Issued {formatIstDateTime(rx.date)}</p>
          </div>
          <Button variant="soft" onClick={() => window.print()}>🖨 Print / Save PDF</Button>
        </div>

        {rx.assessmentSummary && (
          <div className="rx-section">
            <h3>Clinical summary</h3>
            <p>{rx.assessmentSummary}</p>
          </div>
        )}

        <div className="rx-section">
          <h3>Medicines ({rx.medicines.length})</h3>
          <table className="rx-table">
            <thead>
              <tr><th>Medicine</th><th>Dosage</th><th>Frequency</th><th>Duration</th></tr>
            </thead>
            <tbody>
              {rx.medicines.map((m) => (
                <tr key={m.id}>
                  <td className="rx-name">{m.name}{m.instructions ? <span className="rx-mi">{m.instructions}</span> : null}</td>
                  <td>{m.dosage}</td>
                  <td>{m.frequency}</td>
                  <td>{m.duration ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {rx.instructions && (
          <div className="rx-section">
            <h3>General instructions</h3>
            <p className="rx-instr">{rx.instructions}</p>
          </div>
        )}

        {rx.followUpNote && (
          <div className="rx-section rx-followup">
            <h3>Follow-up</h3>
            <p>{rx.followUpNote}</p>
            {rx.followUpAt && <p className="muted">Suggested: {formatIstDateTime(rx.followUpAt)}</p>}
          </div>
        )}

        <p className="rx-disclaimer muted print-hide">
          Electronic prescription • ref {rx.id.slice(0, 8)}… • Dispense only against a valid dermatologist prescription.
        </p>
      </div>
    </div>
  );
}
