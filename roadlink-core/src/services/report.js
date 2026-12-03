// A one-page incident report for the police case file and for review: what was reported, who was sent, and every step
// with its time. Plain HTML with print styles, so any browser can save it as a PDF. Police get the same report without
// patient vitals or dispatcher notes (NFR6).
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const when = (iso) => (iso ? new Date(iso).toLocaleString('en-GB', { timeZone: 'Africa/Harare', dateStyle: 'medium', timeStyle: 'short' }) : '');
const clock = (iso) => (iso ? new Date(iso).toLocaleTimeString('en-GB', { timeZone: 'Africa/Harare', hour: '2-digit', minute: '2-digit' }) : '');
const STATUS = {
  reported: 'Reported', policeNotified: 'Police alerted', policeOnScene: 'Police on scene', ambulanceAssigned: 'Ambulance assigned',
  ambulanceEnRoute: 'Ambulance en route', ambulanceOnScene: 'Ambulance on scene', transporting: 'Transporting',
  hospitalNotified: 'Hospital notified', admitted: 'Admitted', closed: 'Closed',
};
// The words dispatch and the crews see, not the stored codes.
const UNIT_STATE = {
  notified: 'alerted', accepted: 'accepted', onScene: 'on scene', cleared: 'cleared', assigned: 'dispatched', enRoute: 'en route',
  transporting: 'carrying the patient', arrived: 'at hospital', acknowledged: 'expecting the patient', admitted: 'patient admitted',
  diverted: 'could not take the patient',
};
const stateWord = (v) => UNIT_STATE[v] || String(v || '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
const word = (v) => (v ? String(v).charAt(0).toUpperCase() + String(v).slice(1).replace(/_/g, ' ') : v);
const row = (label, value) => (value === undefined || value === null || value === '' ? '' : `<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`);

function renderIncidentReport({ incident: i, timeline, vitals = null, notes = null }) {
  const a = i.assignment || {};
  const units = [
    a.police && ['Police', `${a.police.name} (${stateWord(a.police.state)})`],
    a.ambulance && ['Ambulance', `${a.ambulance.plate_number} (${stateWord(a.ambulance.state)})`],
    ...(a.extra_ambulances || []).map((e) => ['Additional ambulance', `${e.plate_number} (${stateWord(e.state)})${e.hospital ? `, to ${e.hospital.name} (${stateWord(e.hospital.state)})` : ''}`]),
    a.hospital && ['Hospital', `${a.hospital.name} (${stateWord(a.hospital.state)})`],
  ].filter(Boolean);
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Incident ${esc(i.reference_number)}, RoadLink</title>
<style>
  :root { --paper: #f1f3f6; --ink: #0d1117; --muted: #5d6470; --rule: #c6cbd3; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 32px; background: var(--paper); color: var(--ink); font: 14px/1.5 "Chivo Mono", ui-monospace, monospace; }
  main { max-width: 820px; margin: 0 auto; background: #fbfcfd; border: 2px solid var(--ink); padding: 32px; }
  h1 { margin: 0; font-size: 28px; font-weight: 800; letter-spacing: -0.02em; }
  h2 { margin: 28px 0 8px; font-size: 16px; font-weight: 800; padding-bottom: 6px; border-bottom: 2px solid var(--ink); }
  .sub { color: var(--muted); margin: 4px 0 0; }
  dl { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 24px; margin: 0; }
  dt { color: var(--muted); font-size: 12px; } dd { margin: 0; font-weight: 700; }
  table { width: 100%; border-collapse: collapse; } th { text-align: left; font-weight: 500; color: var(--muted); font-size: 12px; border-bottom: 2px solid var(--ink); padding: 6px 8px 6px 0; }
  td { padding: 6px 8px 6px 0; border-bottom: 1px solid var(--rule); vertical-align: top; } td:first-child { white-space: nowrap; font-weight: 700; }
  .foot { margin-top: 28px; color: var(--muted); font-size: 12px; }
  @media print { body { background: none; padding: 0; } main { border: 0; padding: 0; } }
</style></head>
<body><main>
  <h1>Incident ${esc(i.reference_number)}</h1>
  <p class="sub">Reported ${esc(when(i.created_at))}${i.closed_at ? `, closed ${esc(when(i.closed_at))}` : ''}</p>
  <h2>What was reported</h2>
  <dl>
    ${row('Severity', `${word(i.severity)}${i.severity_confirmed ? ' (confirmed at the scene)' : ''}`)}
    ${row('Reported as', i.reported_severity !== i.severity ? word(i.reported_severity) : '')}
    ${row('People hurt', i.verified_victim_count ?? i.victim_count)}
    ${row('Status', STATUS[i.status] || i.status)}
    ${row('Outcome', i.outcome)}
    ${row('Source', word(i.source))}
    ${row('Location', `${i.location_label ? `${i.location_label}, ` : ''}${Number(i.lat).toFixed(5)}, ${Number(i.lng).toFixed(5)} (${i.location_accuracy})`)}
    ${row('Police case number', i.case_reference)}
    ${row('Caller', i.reporter_phone)}
  </dl>
  ${i.description ? `<p>${esc(i.description)}</p>` : ''}${i.hazard_notes ? `<p><strong>Hazard:</strong> ${esc(i.hazard_notes)}</p>` : ''}
  <h2>Who was sent</h2>
  <dl>${units.map(([k, v]) => row(k, v)).join('') || '<div><dd>No units recorded</dd></div>'}</dl>
  ${vitals && vitals.length ? `<h2>Patient vitals</h2>
  <table><thead><tr><th>Time</th><th>Pulse</th><th>Blood pressure</th><th>SpO2</th><th>Consciousness</th><th>Recorded by</th></tr></thead><tbody>
  ${vitals.map((v) => `<tr><td>${esc(clock(v.recorded_at))}</td><td>${esc(v.pulse_bpm ?? '')}</td><td>${v.systolic_bp != null ? esc(`${v.systolic_bp}/${v.diastolic_bp}`) : ''}</td><td>${esc(v.spo2_percent ?? '')}</td><td>${esc(v.consciousness ?? '')}</td><td>${esc(v.recorded_by ?? '')}</td></tr>`).join('')}
  </tbody></table>` : ''}
  <h2>Timeline</h2>
  <table><thead><tr><th>Time</th><th>What happened</th><th>By</th><th>Note</th></tr></thead><tbody>
  ${timeline.map((t) => `<tr><td>${esc(clock(t.created_at))}</td><td>${esc(word(t.event))}</td><td>${esc(t.actor_name || t.actor_role)}</td><td>${esc(t.note ?? '')}</td></tr>`).join('')}
  </tbody></table>
  ${notes && notes.length ? `<h2>Dispatcher notes</h2>
  <table><thead><tr><th>Time</th><th>Note</th><th>By</th><th>Follow-up</th></tr></thead><tbody>
  ${notes.map((n) => `<tr><td>${esc(clock(n.created_at))}</td><td>${esc(n.body)}</td><td>${esc(n.author ?? '')}</td><td>${n.follow_up ? (n.done_at ? `done ${esc(clock(n.done_at))}` : 'open') : ''}</td></tr>`).join('')}
  </tbody></table>` : ''}
  <p class="foot">Generated by RoadLink ${esc(when(new Date().toISOString()))}. Times are Harare time.</p>
</main></body></html>`;
}

module.exports = { renderIncidentReport };
