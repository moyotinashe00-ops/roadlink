import { useEffect, useRef, useState } from 'react';
import EtaRing from './EtaRing.jsx';
import VitalsPanel from './VitalsPanel.jsx';
import { AMBULANCE_STATE, SEVERITY, clock } from '../lib/format.js';
import Icon from './Icon.jsx';

const DIVERT_REASONS = ['No free trauma bay', 'No surgeon available', 'Theatre unavailable', 'Equipment down'];

/** Turn the patient away: pick a common reason or type one. Dispatch sees the reason and picks another hospital. */
function DivertForm({ busy, onSubmit, onCancel }) {
  const [reason, setReason] = useState('');
  const ok = reason.trim().length >= 3;
  return (
    <form className="divert" onSubmit={(e) => { e.preventDefault(); if (ok) onSubmit(reason.trim()); }}>
      <p className="divert__q">Why can&rsquo;t you take this patient?</p>
      <div className="divert__chips">
        {DIVERT_REASONS.map((r) => (
          <button type="button" key={r} className={`chip${reason === r ? ' chip--on' : ''}`} aria-pressed={reason === r} onClick={() => setReason(r)}>{r}</button>
        ))}
      </div>
      <label className="divert__field">Reason
        <input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="Or type the reason" />
      </label>
      <div className="divert__actions">
        <button className="btn btn--danger" type="submit" disabled={busy || !ok}>Send to dispatch</button>
        <button className="btn btn--ghost" type="button" onClick={onCancel}>Back</button>
      </div>
    </form>
  );
}

export default function IncidentCard({ incident, now, index, isNew, busy, freeBays, onAcknowledge, onAdmit, onReserveBay, onDivert, onTimeline }) {
  const sev = SEVERITY[incident.severity] || SEVERITY.minor;
  const hospital = incident.assignment.hospital;
  const amb = incident.assignment.ambulance;
  const police = incident.assignment.police;
  const patients = incident.verified_victim_count ?? incident.victim_count;

  // Two-step "admitted" so a mis-click can't close the loop for the dispatcher by accident.
  const [confirming, setConfirming] = useState(false);
  const [diverting, setDiverting] = useState(false);
  const noBay = freeBays === 0;
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  const armAdmit = () => {
    setConfirming(true);
    timer.current = setTimeout(() => setConfirming(false), 4000);
  };

  return (
    <article className={`card card--${sev.tone}${isNew ? ' card--new' : ''}`} style={{ '--i': index }}>
      <header className="card__head">
        <div>
          <h3 className="card__ref">{incident.reference_number}{incident.is_practice && <span className="tag-practice">practice</span>}</h3>
          <span className="card__time">Notified {clock(hospital.assigned_at)}</span>
          {incident.case_reference && <span className="card__case" data-testid="case-reference">Police case {incident.case_reference}</span>}
        </div>
        <span className={`badge badge--${sev.tone}`}>{sev.label}</span>
      </header>
      {hospital.bay_reserved && <p className="card__bay" data-testid="bay-held">Trauma bay held for this patient</p>}
      {hospital.role === 'additional' && (
        <p className="card__extra" data-testid="additional-crew">One of several patients from this crash. This crew&rsquo;s patient comes to you; the others go elsewhere.</p>
      )}

      <div className="card__body">
        <EtaRing hospital={hospital} ambulanceState={amb && amb.state} now={now} />
        <dl className="facts">
          <div>
            {/* An extra crew brings one of the crash's patients; the count is everyone hurt at the scene. */}
            <dt>{hospital.role === 'additional' ? 'Hurt at the scene' : 'Patients'}</dt>
            <dd>{patients}{incident.verified_victim_count != null && <small> confirmed by police</small>}</dd>
          </div>
          <div>
            <dt>Ambulance</dt>
            <dd>{amb ? <>{amb.plate_number} <small>{AMBULANCE_STATE[amb.state] || amb.state}</small></> : 'Not yet assigned'}</dd>
          </div>
          {police && ['onScene', 'cleared'].includes(police.state) && (
            <div><dt>Police</dt><dd>On scene <small>{police.name}</small></dd></div>
          )}
        </dl>
      </div>

      <VitalsPanel vitals={incident.latest_vitals} />

      {incident.description && <p className="card__note">{incident.description}</p>}
      {incident.hazard_notes && <p className="card__hazard"><strong>Hazard:</strong> {incident.hazard_notes}</p>}

      {diverting ? (
        <DivertForm busy={busy} onCancel={() => setDiverting(false)} onSubmit={(reason) => { setDiverting(false); onDivert(incident.id, reason); }} />
      ) : (
        <footer className="card__actions">
          {hospital.state === 'notified' && (
            <>
              <button className="btn btn--primary" disabled={busy || noBay} title={noBay ? 'No trauma bay is free. Update your capacity first.' : undefined}
                onClick={() => onAcknowledge(incident.id, true)}>
                <Icon name="bay" />Acknowledge &amp; hold a bay
              </button>
              <button className="btn" disabled={busy} onClick={() => onAcknowledge(incident.id, false)}><Icon name="admit" />Acknowledge only</button>
            </>
          )}
          {hospital.state === 'acknowledged' && (
            <>
              {confirming
                ? <button className="btn btn--confirm" disabled={busy} onClick={() => { setConfirming(false); onAdmit(incident.id); }}>Confirm: patient received</button>
                : <button className="btn btn--primary" disabled={busy} onClick={armAdmit}><Icon name="admit" />Mark admitted</button>}
              {!hospital.bay_reserved && <button className="btn" disabled={busy || noBay} onClick={() => onReserveBay(incident.id)}><Icon name="bay" />Hold a bay</button>}
            </>
          )}
          {['notified', 'acknowledged'].includes(hospital.state) && (
            <button className="btn btn--ghost btn--warn" disabled={busy} onClick={() => setDiverting(true)}><Icon name="divert" />Can&rsquo;t take</button>
          )}
          <button className="btn btn--ghost" onClick={() => onTimeline(incident)}><Icon name="timeline" />Timeline</button>
        </footer>
      )}
    </article>
  );
}
