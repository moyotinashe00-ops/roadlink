import { useCallback, useEffect, useState } from 'react';
import { SEVERITY, STATUS, ageLabel, clock } from '../lib/format.js';
import { needs } from '../lib/board.js';
import { useDialog } from '../lib/dialog.js';

const missing = (i) => {
  const n = needs(i);
  return [n.police && 'police', n.ambulance && (n.ambulanceOverdue ? 'ambulance (overdue)' : 'ambulance'), n.hospital && 'hospital'].filter(Boolean);
};

/**
 * The shift handover: every open incident with what it still lacks, and every follow-up nobody has ticked off. The
 * outgoing dispatcher reads it through with the incoming one, ticks off what is done, and can print it.
 */
export default function HandoverDialog({ api, now, onClose, onOpenIncident, onError }) {
  const [data, setData] = useState(null);
  const box = useDialog(onClose);
  const load = useCallback(() => api.handover().then(setData).catch(onError), [api, onError]);
  useEffect(() => { load(); }, [load]);

  async function tick(f) {
    try { await api.setNoteDone(f.incident_id, f.id, true); await load(); } catch (e) { onError(e); }
  }

  return (
    <div className="scrim handover-scrim" role="presentation">
      <section ref={box} tabIndex={-1} className="dialog dialog--wide handover" role="dialog" aria-modal="true" aria-label="Shift handover">
        <header className="dialog__head">
          <h2>Shift handover</h2>
          {data && <p className="muted">Prepared {clock(data.generated_at)}</p>}
        </header>
        {!data ? <p className="muted">Loading&hellip;</p> : (
          <>
            <h3>Still to do <span className="count">{data.followups.length}</span></h3>
            {data.followups.length === 0 ? <p className="muted">No open follow-ups.</p> : (
              <ul className="handover__list">
                {data.followups.map((f) => (
                  <li key={f.id}>
                    <button type="button" className="link" onClick={() => onOpenIncident(f.incident_id)}>{f.reference_number}</button>
                    <span className="handover__body">{f.body}</span>
                    <small>{f.author} at {clock(f.created_at)}{f.status === 'closed' ? ', incident closed' : ''}</small>
                    <button type="button" className="btn btn--ghost" onClick={() => tick(f)}>Done</button>
                  </li>
                ))}
              </ul>
            )}
            <h3>Open incidents <span className="count">{data.open.length}</span></h3>
            {data.open.length === 0 ? <p className="muted">No open incidents.</p> : (
              <table className="adm-table">
                <thead><tr><th>Incident</th><th>Severity</th><th>Status</th><th>Reported</th><th>Still needs</th></tr></thead>
                <tbody>
                  {data.open.map((i) => (
                    <tr key={i.id}>
                      <td><button type="button" className="link" onClick={() => onOpenIncident(i.id)}>{i.reference_number}</button></td>
                      <td><span className={`badge badge--${(SEVERITY[i.severity] || SEVERITY.minor).tone}`}>{(SEVERITY[i.severity] || SEVERITY.minor).label}</span></td>
                      <td>{STATUS[i.status] || i.status}</td>
                      <td>{ageLabel(i.created_at, now)} ago</td>
                      <td>{missing(i).join(', ') || 'nothing'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </>
        )}
        <div className="dialog__actions">
          <button type="button" className="btn btn--ghost" onClick={() => window.print()} disabled={!data}>Print</button>
          <button type="button" className="btn btn--primary" onClick={onClose} data-autofocus>Close</button>
        </div>
      </section>
    </div>
  );
}
