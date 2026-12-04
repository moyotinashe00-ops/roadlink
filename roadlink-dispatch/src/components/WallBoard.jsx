import { useEffect } from 'react';
import { SEVERITY, STATUS, ageLabel, clock } from '../lib/format.js';
import { needs } from '../lib/board.js';

const ROWS = 9; // what reads from across a room on a wall screen

/**
 * The control-room wall: a read-only departures board for a TV, in type large enough to read across the room. It does
 * not scroll or rotate; when more incidents are open than fit, the last line says how many more.
 * Open with the "Wall view" button or the #wall address; leave with Escape or "Exit wall view".
 */
export default function WallBoard({ open, now, live, onExit }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onExit(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onExit]);

  const shown = open.slice(0, ROWS);
  return (
    <main className="wall" aria-label="Wall board">
      <header className="wall__head">
        <h1>Open incidents</h1>
        <p className="wall__count" aria-label={`${open.length} open`}>{open.length}</p>
        <p className="wall__clock" aria-label="Time now">{clock(new Date(now).toISOString())}</p>
        <p className={`wall__live wall__live--${live}`}>{live === 'online' ? 'Live' : 'Reconnecting'}</p>
        <button type="button" className="btn btn--ghost" onClick={onExit}>Exit wall view</button>
      </header>
      {open.length === 0 ? <p className="wall__empty">No open incidents.</p> : (
        <table className="wall__table">
          <thead><tr><th>Incident</th><th>Place</th><th>Severity</th><th>Status</th><th>Still needs</th><th className="num">Waiting</th></tr></thead>
          <tbody>
            {shown.map((i) => {
              const n = needs(i);
              const gaps = [n.police && 'Police', n.ambulance && 'Ambulance', n.hospital && 'Hospital'].filter(Boolean);
              const sev = SEVERITY[i.severity] || SEVERITY.minor;
              return (
                <tr key={i.id}>
                  <td className="wall__ref">{i.reference_number}{i.is_practice && <> <span className="tag tag--practice">practice</span></>}</td>
                  <td>{i.location_label || `${i.lat.toFixed(3)}, ${i.lng.toFixed(3)}`}</td>
                  <td><span className={`badge badge--${sev.tone}`}>{sev.label}</span></td>
                  <td>{STATUS[i.status] || i.status}</td>
                  <td>{gaps.length ? gaps.map((g) => <span key={g} className={`wall__gap${g === 'Ambulance' && n.ambulanceOverdue ? ' wall__gap--late' : ''}`}>{g}</span>) : <span className="wall__ok">Covered</span>}</td>
                  <td className="num wall__age">{ageLabel(i.created_at, now)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {open.length > ROWS && <p className="wall__more">and {open.length - ROWS} more on the dispatch console</p>}
    </main>
  );
}
