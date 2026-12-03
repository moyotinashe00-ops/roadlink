import { etaRemainingSeconds, formatCountdown } from '../lib/format.js';

/**
 * The signature element: the arrival time set as a sign, a big figure on an ink plate with a bar that drains toward
 * the ambulance's arrival. Amber while it counts down, an amber fill once it is overdue, cobalt when the crew is at the door.
 */
export default function EtaRing({ hospital, ambulanceState, now }) {
  if (ambulanceState === 'arrived') {
    return (
      <div className="eta eta--door" role="status" aria-label="Ambulance has arrived">
        <span className="eta__big">AT DOOR</span>
      </div>
    );
  }
  const remaining = etaRemainingSeconds(hospital, now);
  if (remaining === null) {
    return <div className="eta eta--none"><span className="eta__big">No ETA yet</span></div>;
  }

  const total = hospital.eta_minutes * 60;
  const frac = Math.max(0, Math.min(1, remaining / total));
  const tone = remaining < 0 ? 'late' : remaining < 120 ? 'soon' : 'ok';

  return (
    <div className={`eta eta--${tone}`} role="timer" aria-label={`Estimated arrival ${formatCountdown(remaining)}`}>
      <span className="eta__time">{formatCountdown(remaining)}</span>
      <span className="eta__cap">{remaining < 0 ? 'overdue' : 'to arrival'}</span>
      <span className="eta__bar" aria-hidden="true"><i style={{ transform: `scaleX(${frac})` }} /></span>
    </div>
  );
}
