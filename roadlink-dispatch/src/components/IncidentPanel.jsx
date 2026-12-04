import { useCallback, useEffect, useState } from 'react';
import Icon from './Icon.jsx';
import {
  AMBULANCE_STATE, COMMITTED, HOSPITAL_STATE, POLICE_STATE, SEVERITY, STATUS, ageLabel, clock, distanceLabel, etaLabel, minutesLabel, vitalsRows,
} from '../lib/format.js';

const eventLabel = (e) => {
  const t = String(e || '').replace(/^incident_/, '').replace(/_/g, ' ');
  return t.charAt(0).toUpperCase() + t.slice(1);
};

/** The newest vitals the ambulance crew has recorded (also what the receiving hospital sees). */
function Vitals({ vitals }) {
  return (
    <section className="vitals ticks" aria-label="Patient vitals">
      <h4 className="vitals__title">Crew vitals <small>recorded {clock(vitals.recorded_at)}</small></h4>
      <dl className="vitals__grid">
        {vitalsRows(vitals).map((r) => (
          <div key={r.key}><dt>{r.label}</dt><dd>{r.value}{r.unit && <small> {r.unit}</small>}</dd></div>
        ))}
      </dl>
    </section>
  );
}

function Photo({ api, incidentId }) {
  const [url, setUrl] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let made = null;
    let cancelled = false;
    api.photo(incidentId).then((blob) => { if (!cancelled) { made = URL.createObjectURL(blob); setUrl(made); } }).catch(() => setFailed(true));
    return () => { cancelled = true; if (made) URL.revokeObjectURL(made); };
  }, [api, incidentId]);
  if (failed) return <p className="muted">A photo was attached but could not be loaded.</p>;
  return url ? <img className="photo" src={url} alt="Scene, sent by the reporter" /> : <p className="muted">Loading photo&hellip;</p>;
}

function Timeline({ api, incidentId, version }) {
  const [rows, setRows] = useState(null);
  useEffect(() => { api.timeline(incidentId).then(setRows).catch(() => setRows([])); }, [api, incidentId, version]);
  if (!rows) return <p className="muted">Loading&hellip;</p>;
  return (
    <ol className="timeline">
      {rows.map((r) => (
        <li key={r.id}>
          <time>{clock(r.created_at)}</time>
          <div><strong>{eventLabel(r.event)}</strong><small>{r.actor_name || r.actor_role}{r.note ? `: ${r.note}` : ''}</small></div>
        </li>
      ))}
    </ol>
  );
}

/** Dispatcher notes. Only the desk sees the text; a follow-up stays on the shift handover until it is ticked off. */
function Notes({ api, incidentId, version, onError }) {
  const [rows, setRows] = useState(null);
  const [body, setBody] = useState('');
  const [followUp, setFollowUp] = useState(false);
  const [saving, setSaving] = useState(false);
  const [writing, setWriting] = useState(false);
  useEffect(() => { setWriting(false); setBody(''); setFollowUp(false); }, [incidentId]);
  useEffect(() => {
    let live = true;
    api.notes(incidentId).then((r) => { if (live) setRows(r); }).catch(() => { if (live) setRows([]); });
    return () => { live = false; };
  }, [api, incidentId, version]);
  async function add(e) {
    e.preventDefault();
    const text = body.trim();
    if (!text) return;
    setSaving(true);
    try { setRows(await api.addNote(incidentId, text, followUp)); setBody(''); setFollowUp(false); setWriting(false); } catch (err) { onError(err); } finally { setSaving(false); }
  }
  async function tick(n) {
    try { setRows(await api.setNoteDone(incidentId, n.id, !n.done_at)); } catch (err) { onError(err); }
  }
  return (
    <>
      {!rows ? <p className="muted">Loading&hellip;</p> : rows.length === 0 ? <p className="muted">No notes yet.</p> : (
        <ul className="notes">
          {rows.map((n) => (
            <li key={n.id} className={`note${n.done_at ? ' note--done' : ''}`}>
              <div>
                <p className="note__body">{n.body}</p>
                <small className="muted">{n.author || 'Dispatcher'}, {clock(n.created_at)}{n.done_at ? `. Done by ${n.done_by || 'dispatcher'} at ${clock(n.done_at)}` : ''}</small>
              </div>
              {n.follow_up && (
                <label className="note__tick">
                  <input type="checkbox" checked={!!n.done_at} onChange={() => tick(n)} />
                  <span>{n.done_at ? 'Done' : 'To do'}</span>
                </label>
              )}
            </li>
          ))}
        </ul>
      )}
      {!writing ? (
        <button type="button" className="btn btn--ghost" onClick={() => setWriting(true)}><Icon name="note" />Add a note</button>
      ) : (
      <form className="note-form" onSubmit={add}>
        <label className="visually-hidden" htmlFor={`note-${incidentId}`}>New note</label>
        <textarea id={`note-${incidentId}`} autoFocus rows={2} maxLength={500} value={body} placeholder="Phoned Parirenyatwa, bay confirmed"
          onChange={(e) => setBody(e.target.value)} />
        <div className="note-form__row">
          <label className="check"><input type="checkbox" checked={followUp} onChange={(e) => setFollowUp(e.target.checked)} /> <span>Follow up next shift</span></label>
          <span className="note-form__btns">
            <button className="btn btn--ghost" type="button" onClick={() => setWriting(false)}>Cancel</button>
            <button className="btn" type="submit" disabled={saving || !body.trim()}>Save note</button>
          </span>
        </div>
      </form>
      )}
    </>
  );
}

function Section({ title, tone, children, aside }) {
  return (
    <section className={`sect${tone ? ` sect--${tone}` : ''}`}>
      <header><h3>{title}</h3>{aside}</header>
      {children}
    </section>
  );
}

export default function IncidentPanel({ api, incident, now, onUpdated, onCloseRequest, onError, alsoOpenBy = [] }) {
  const open = incident.status !== 'closed';
  const a = incident.assignment || {};
  const sev = SEVERITY[incident.severity] || SEVERITY.minor;
  const ambId = a.ambulance?.ambulance_id;
  const hospId = a.hospital?.hospital_id;
  const policeId = a.police?.unit_id;
  // Once a unit has accepted or arrived it cannot be taken away; before that the dispatcher may change it.
  const canChangePolice = open && (!a.police || ['notified', 'cleared'].includes(a.police.state));
  const committed = !!a.ambulance && COMMITTED.includes(a.ambulance.state);

  const [recs, setRecs] = useState(null);
  const [recsFailed, setRecsFailed] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const [choosingPolice, setChoosingPolice] = useState(false);
  const [adding, setAdding] = useState(false); // choosing an additional ambulance
  const [breakdown, setBreakdown] = useState(false);
  const [showTimeline, setShowTimeline] = useState(false);

  const loadRecs = useCallback(async () => {
    setRecsFailed(false);
    try { setRecs(await api.recommendations(incident.id)); } catch (e) { setRecsFailed(true); onError(e); }
  }, [api, incident.id, onError]);

  const extras = a.extra_ambulances || [];
  useEffect(() => { setReplacing(false); setBreakdown(false); setShowTimeline(false); setChoosingPolice(false); setAdding(false); }, [incident.id]);
  useEffect(() => { if (open) loadRecs(); else setRecs(null); }, [open, incident.id, ambId, hospId, policeId, extras.length, loadRecs]);

  async function act(fn) {
    setBusy(true);
    try { onUpdated(await fn()); setReplacing(false); setBreakdown(false); setChoosingPolice(false); setAdding(false); } catch (e) { onError(e); } finally { setBusy(false); }
  }
  const assignAmbulance = (ambulanceId) => act(() => api.assignAmbulance(incident.id, { ambulanceId, force: committed }));
  const assignPolice = (policeUnitId) => act(() => api.assignPolice(incident.id, policeUnitId));
  const assignHospital = (hospitalId) => act(() => api.assignHospital(incident.id, hospitalId));
  const assignCrewHospital = (ambulanceId, hospitalId) => act(() => api.assignCrewHospital(incident.id, ambulanceId, hospitalId));

  // Opens the printable report in a new tab; the browser prints it or saves it as a PDF.
  async function printReport() {
    setPrinting(true);
    try {
      const blob = await api.reportHtml(incident.id);
      const url = URL.createObjectURL(new Blob([blob], { type: 'text/html' }));
      const w = window.open(url, '_blank', 'noopener');
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      if (!w) onError(new Error('The browser blocked the report window. Allow pop-ups for this site and try again.'));
    } catch (e) { onError(e); } finally { setPrinting(false); }
  }
  const addAmbulance = (ambulanceId) => act(() => api.addAmbulance(incident.id, ambulanceId));
  const releaseAmbulance = (ambulanceId) => act(() => api.releaseAmbulance(incident.id, ambulanceId));
  const diverted = a.hospital?.state === 'diverted';

  const choosingAmbulance = open && (!a.ambulance || replacing);
  const recsPending = !recs && (recsFailed
    ? <p className="warn">Suggestions could not be loaded. <button className="btn btn--ghost" onClick={loadRecs}>Retry</button></p>
    : <p className="muted">Loading&hellip;</p>);
  const noFreeBay = !!recs && recs.hospitals?.length > 0 && !recs.hospitals.some((h) => h.has_capacity);
  const blocked = busy || (committed && !breakdown);

  return (
    <div className="panel" aria-label={`Incident ${incident.reference_number}`}>
      <header className="panel__head">
        <div>
          <h2>{incident.reference_number} {incident.is_practice && <span className="tag tag--practice">practice</span>}</h2>
          <p className="panel__status"><span>{STATUS[incident.status] || incident.status}</span> <span className="muted">reported {ageLabel(incident.created_at, now)} ago</span></p>
        </div>
        <span className={`badge badge--${sev.tone}`}>{sev.label}</span>
      </header>
      {incident.is_practice && (
        <p className="muted practice-note">A practice incident, made in training mode. Nothing about it is sent to anyone.</p>
      )}
      {alsoOpenBy.length > 0 && (
        <p className="also-open" data-testid="also-open">Also open on {alsoOpenBy.join(', ')}&rsquo;s screen.</p>
      )}
      {incident.severity_confirmed && (
        <p className="muted" data-testid="severity-provenance">
          Confirmed by police at the scene.{incident.reported_severity && incident.reported_severity !== incident.severity
            ? <> Citizens reported <b>{(SEVERITY[incident.reported_severity] || SEVERITY.minor).label.toLowerCase()}</b>.</> : null}
        </p>
      )}
      {open && !a.ambulance && incident.ambulance_alert_at && (
        <p className="warn" role="alert" data-testid="ambulance-overdue">
          No ambulance has been assigned {ageLabel(incident.created_at, now)} after the report. Assign one below, or close the incident if none is needed.
        </p>
      )}

      <dl className="facts">
        <div><dt>Patients</dt><dd>{incident.victim_count}</dd></div>
        <div><dt>Reports merged</dt><dd>{incident.report_count || 1}</dd></div>
        <div className="facts__wide"><dt>Location</dt><dd>{incident.location_label || `${incident.lat.toFixed(5)}, ${incident.lng.toFixed(5)}`}
          <small>{incident.location_accuracy === 'approximate' ? ' approximate' : ' GPS'}</small></dd></div>
        {incident.reporter_phone && (
          <div className="facts__wide"><dt>Caller</dt><dd><a href={`tel:${incident.reporter_phone.replace(/\s/g, '')}`}>{incident.reporter_phone}</a></dd></div>
        )}
        {incident.case_reference && <div className="facts__wide"><dt>Police case</dt><dd>{incident.case_reference}</dd></div>}
      </dl>
      {incident.description && <p className="desc">{incident.description}</p>}
      {incident.hazard_notes && <p className="hazard"><b>Hazard:</b> {incident.hazard_notes}</p>}
      {incident.latest_vitals && <Vitals vitals={incident.latest_vitals} />}
      {incident.has_photo && <Photo api={api} incidentId={incident.id} />}

      <Section title="Police" tone={a.police ? 'ok' : 'bad'}
        aside={canChangePolice && a.police && !choosingPolice && <button className="btn btn--ghost" onClick={() => setChoosingPolice(true)}>Change</button>}>
        {a.police ? (
          <p className="assigned"><strong>{a.police.name || 'Police unit'}</strong><span className="state">{POLICE_STATE[a.police.state] || a.police.state}</span></p>
        ) : (
          <p className="warn">No police unit is alerted. Choose one below, or phone the nearest station.</p>
        )}
        {open && a.police?.state === 'notified' && <p className="muted">Waiting for the unit to accept.</p>}
        {canChangePolice && (choosingPolice || !a.police) && (
          <>
            <div className="recs__top">
              <span className="muted">Police units, available first</span>
              <button className="btn btn--primary" disabled={busy} onClick={() => assignPolice(undefined)}><Icon name="police" />Alert nearest</button>
            </div>
            {!recs ? recsPending : (
              <ul className="recs">
                {(recs.police || []).filter((p) => p.id !== policeId).map((p) => (
                  <li key={p.id} className="rec">
                    <div><strong>{p.name}</strong>
                      {!p.is_available && <span className="tag tag--warn">busy</span>}
                      {p.location_stale && <span className="tag tag--warn">old position</span>}</div>
                    <div className="rec__nums"><span>{distanceLabel(p.distance_m)}</span><span>{etaLabel(p.eta_minutes, p.eta_source)}</span></div>
                    <button className="btn" disabled={busy} onClick={() => assignPolice(p.id)}>Alert</button>
                  </li>
                ))}
              </ul>
            )}
            {choosingPolice && <button className="btn btn--ghost" onClick={() => setChoosingPolice(false)}>Keep current unit</button>}
          </>
        )}
      </Section>

      <Section title="Ambulance" tone={a.ambulance ? 'ok' : (open ? 'bad' : undefined)}
        aside={open && a.ambulance && !replacing && <button className="btn btn--ghost" onClick={() => setReplacing(true)}>Replace</button>}>
        {a.ambulance && (
          <p className="assigned">
            <strong>{a.ambulance.plate_number}</strong>
            <span className="state">{AMBULANCE_STATE[a.ambulance.state] || a.ambulance.state}</span>
            {a.ambulance.eta_minutes != null && a.ambulance.state !== 'arrived' && <span className="eta">ETA {etaLabel(a.ambulance.eta_minutes, a.ambulance.eta_source)}</span>}
          </p>
        )}
        {extras.length > 0 && (
          <ul className="crews" aria-label="Additional ambulances">
            {extras.map((x) => (
              <li key={x.ambulance_id} className="assigned assigned--extra">
                <strong>{x.plate_number}</strong>
                <span className="state">{AMBULANCE_STATE[x.state] || x.state}</span>
                {x.eta_minutes != null && !COMMITTED.includes(x.state) && <span className="eta">ETA {etaLabel(x.eta_minutes, x.eta_source)}</span>}
                {x.hospital && (
                  <span className="crew__dest">to {x.hospital.name}{x.hospital.bay_reserved ? ', bay ready' : ''}{x.hospital.state === 'diverted' ? ', diverted' : ''}</span>
                )}
                {open && !['transporting', 'arrived'].includes(x.state) && (
                  <button className="btn btn--ghost" disabled={busy} onClick={() => releaseAmbulance(x.ambulance_id)}>Stand down</button>
                )}
                {open && recs && recs.hospitals.length > 0 && !['arrived'].includes(x.state) && (
                  <label className="crew__pick">
                    <span className="visually-hidden">Hospital for {x.plate_number}</span>
                    <select value="" disabled={busy} onChange={(e) => e.target.value && assignCrewHospital(x.ambulance_id, e.target.value)}>
                      <option value="">{x.hospital ? 'Change hospital' : 'Choose hospital'}</option>
                      {recs.hospitals.filter((h) => h.id !== x.hospital?.hospital_id).map((h) => (
                        <option key={h.id} value={h.id}>{h.name}: {h.trauma_bays_free} free</option>
                      ))}
                    </select>
                  </label>
                )}
              </li>
            ))}
          </ul>
        )}
        {open && a.ambulance && !replacing && !adding && (
          <button className="btn btn--ghost" data-testid="add-ambulance" onClick={() => setAdding(true)}>
            + Send another ambulance{incident.victim_count > 1 ? ` (${incident.victim_count} patients)` : ''}
          </button>
        )}
        {adding && (
          <>
            <div className="recs__top">
              <span className="muted">Another crew, closest first</span>
              <button className="btn btn--primary" disabled={busy} onClick={() => addAmbulance(undefined)}><Icon name="ambulance" />Send nearest</button>
            </div>
            {!recs ? recsPending : recs.ambulances.length === 0 ? (
              <p className="warn">No other ambulance is available right now.</p>
            ) : (
              <ul className="recs">
                {recs.ambulances.map((r) => (
                  <li key={r.id} className="rec">
                    <div><strong>{r.plate_number}</strong><small>{r.provider}</small>
                      {r.location_stale && <span className="tag tag--warn">old position</span>}</div>
                    <div className="rec__nums"><span>{distanceLabel(r.distance_m)}</span><span>{etaLabel(r.eta_minutes, r.eta_source)}</span></div>
                    <button className="btn" disabled={busy} onClick={() => addAmbulance(r.id)}>Send</button>
                  </li>
                ))}
              </ul>
            )}
            <button className="btn btn--ghost" onClick={() => setAdding(false)}>Cancel</button>
          </>
        )}
        {choosingAmbulance && (
          <>
            {committed && (
              <label className="confirm">
                <input type="checkbox" checked={breakdown} onChange={(e) => setBreakdown(e.target.checked)} />
                <span>The crew is already {AMBULANCE_STATE[a.ambulance.state].toLowerCase()}. Replace only if the vehicle has broken down.</span>
              </label>
            )}
            <div className="recs__top">
              <span className="muted">Available ambulances, closest first</span>
              <button className="btn btn--primary" disabled={blocked} onClick={() => assignAmbulance(undefined)}><Icon name="ambulance" />Auto-assign best</button>
            </div>
            {!recs ? recsPending : recs.ambulances.length === 0 ? (
              <p className="warn">No ambulance is available right now.</p>
            ) : (
              <ul className="recs">
                {recs.ambulances.map((r) => (
                  <li key={r.id} className="rec">
                    <div><strong>{r.plate_number}</strong><small>{r.provider}</small>
                      {r.location_stale && <span className="tag tag--warn">old position</span>}</div>
                    <div className="rec__nums"><span>{distanceLabel(r.distance_m)}</span><span>{etaLabel(r.eta_minutes, r.eta_source)}</span></div>
                    <button className="btn" disabled={blocked} onClick={() => assignAmbulance(r.id)}>Assign</button>
                  </li>
                ))}
              </ul>
            )}
            {replacing && <button className="btn btn--ghost" onClick={() => { setReplacing(false); setBreakdown(false); }}>Keep current ambulance</button>}
          </>
        )}
      </Section>

      <Section title="Hospital" tone={a.hospital && !diverted ? 'ok' : (open && a.ambulance ? 'bad' : undefined)}>
        {a.hospital && (
          <p className="assigned">
            <strong>{a.hospital.name}</strong>
            <span className="state">{HOSPITAL_STATE[a.hospital.state] || a.hospital.state}</span>
            {a.hospital.bay_reserved && <span className="tag tag--ok">bay ready</span>}
            {a.hospital.phone && <a className="eta" href={`tel:${a.hospital.phone.replace(/\s/g, '')}`}>{a.hospital.phone}</a>}
          </p>
        )}
        {open && diverted && (
          <p className="warn" role="alert" data-testid="hospital-diverted">
            {a.hospital.name} cannot take this patient{a.hospital.note ? `: ${a.hospital.note}` : ''}. Choose another hospital below.
          </p>
        )}
        {open && !a.ambulance && <p className="muted">Assign an ambulance first; the hospital ETA depends on it.</p>}
        {open && a.ambulance && (
          <>
            <p className="muted">{a.hospital ? 'Change hospital' : 'Hospitals, closest with free trauma bays first'}</p>
            {noFreeBay && (
              <p className="warn" role="alert" data-testid="no-free-bay">No suggested hospital has a free trauma bay. Phone ahead before sending the patient.</p>
            )}
            {!recs ? recsPending : (
              <ul className="recs">
                {recs.hospitals.filter((h) => h.id !== hospId).map((h) => (
                  <li key={h.id} className="rec">
                    <div><strong>{h.name}</strong>
                      <small>{h.trauma_bays_free} of {h.trauma_bays_total} trauma bays free</small>
                      {!h.has_capacity && <span className="tag tag--bad">full</span>}
                      {h.capacity_stale && <span className="tag tag--warn" title="The hospital has not confirmed its bay count recently">numbers {minutesLabel(h.capacity_age_min)} old: phone to confirm</span>}</div>
                    <div className="rec__nums"><span>{distanceLabel(h.distance_m)}</span><span>{etaLabel(h.eta_minutes, h.eta_source)}</span></div>
                    <button className="btn" disabled={busy} onClick={() => assignHospital(h.id)}>Assign</button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </Section>

      <Section title="Notes">
        <Notes api={api} incidentId={incident.id} version={incident.updated_at} onError={onError} />
      </Section>

      <Section title="Timeline" aside={<button className="btn btn--ghost" onClick={() => setShowTimeline((v) => !v)}>{showTimeline ? 'Hide' : 'Show'}</button>}>
        {showTimeline && <Timeline api={api} incidentId={incident.id} version={incident.updated_at} />}
      </Section>

      <div className="panel__foot">
        <button className="btn btn--ghost" disabled={printing} onClick={printReport}><Icon name="print" />{printing ? 'Preparing…' : 'Print report'}</button>
        {open && <button className="btn btn--danger btn--wide" onClick={onCloseRequest}><Icon name="close" />Close incident</button>}
      </div>
    </div>
  );
}
