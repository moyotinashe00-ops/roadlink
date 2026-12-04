import { useCallback, useEffect, useState } from 'react';
import { ageLabel } from '../lib/format.js';
import { useDialog } from '../lib/dialog.js';

const TABS = [['summary', 'Summary'], ['users', 'Users'], ['ambulances', 'Ambulances'], ['police', 'Police units'], ['hospitals', 'Hospitals'], ['mode', 'Server mode']];
const ROLES = ['dispatcher', 'police', 'ambulance', 'hospital', 'admin'];

/** 197 -> "3 min 17 s". No data yet (nothing has reached that stage) -> a plain message, never "0". */
export const duration = (s) => (s == null ? 'no data yet' : s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`);

function Toggle({ row, label, onChange }) {
  return (
    <button className="btn btn--ghost" aria-label={`${row.is_active ? 'Disable' : 'Enable'} ${label}`} onClick={() => onChange(!row.is_active)}>
      {row.is_active ? 'Disable' : 'Enable'}
    </button>
  );
}
const State = ({ active, children }) => <span className={`state${active ? '' : ' state--off'}`}>{active ? children : 'Disabled'}</span>;

function Kpi({ label, value }) {
  return <div className="kpi"><span>{label}</span><b>{value}</b></div>;
}

const STAGES = {
  report_to_police_accepted: 'Report to police accepting',
  report_to_police_on_scene: 'Report to police on scene',
  report_to_ambulance_assigned: 'Report to ambulance assigned',
  ambulance_assigned_to_on_scene: 'Ambulance assigned to on scene',
  report_to_ambulance_on_scene: 'Report to ambulance on scene',
  report_to_hospital_admission: 'Report to hospital admission',
};

function SummaryTab({ api, onError }) {
  const [days, setDays] = useState(30);
  const [s, setS] = useState(null);
  const [t, setT] = useState(null);
  const [exporting, setExporting] = useState(false);
  const fromIso = useCallback(() => new Date(Date.now() - days * 86400000).toISOString(), [days]);
  useEffect(() => {
    let cancelled = false;
    setS(null); setT(null);
    Promise.all([api.summary(fromIso()), api.responseTimes(fromIso())])
      .then(([sum, times]) => { if (!cancelled) { setS(sum); setT(times); } }).catch(onError);
    return () => { cancelled = true; };
  }, [api, fromIso, onError]);

  async function exportCsv() {
    setExporting(true);
    try {
      const url = URL.createObjectURL(await api.incidentsCsv(fromIso()));
      const link = document.createElement('a');
      link.href = url; link.download = `roadlink-incidents-last-${days}-days.csv`;
      document.body.appendChild(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) { onError(e); } finally { setExporting(false); }
  }

  const eta = t && t.eta_accuracy;
  return (
    <section>
      <div className="admin__bar">
        <h2>How fast is the response?</h2>
        <div className="admin__tools">
          <label className="field field--inline">Period
            <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
              <option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option>
            </select>
          </label>
          <button className="btn btn--ghost" disabled={exporting} onClick={exportCsv}>{exporting ? 'Exporting\u2026' : 'Download CSV'}</button>
        </div>
      </div>
      {!s || !t ? <p className="muted">Loading&hellip;</p> : (
        <>
          <div className="kpis">
            <Kpi label="Incidents" value={s.total_incidents} />
            <Kpi label="Closed" value={s.closed_incidents} />
            <Kpi label="Severity corrected at scene" value={t.severity_corrected} />
            <Kpi label="ETAs within 3 min" value={eta.within_3_min_pct == null ? 'no data yet' : `${eta.within_3_min_pct}%`} />
          </div>
          <table className="adm-table adm-table--times">
            <thead><tr><th>Stage</th><th>Median</th><th>9 in 10 within</th><th>Average</th><th>Incidents</th></tr></thead>
            <tbody>
              {t.intervals.map((r) => (
                <tr key={r.key}>
                  <td>{STAGES[r.key] || r.key}</td>
                  <td><b>{duration(r.p50_s)}</b></td>
                  <td>{duration(r.p90_s)}</td>
                  <td>{duration(r.avg_s)}</td>
                  <td>{r.n}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted">
            Measured from the audit trail, from the moment the report was received. The median is the typical case; &ldquo;9 in 10 within&rdquo;
            is the 90th percentile, the wait the unluckiest one in ten people had.
            {eta.n > 0 && <> Ambulance ETAs were off by {eta.mean_abs_error_min} min on average
              ({eta.mean_error_min > 0 ? `crews arrived ${eta.mean_error_min} min later than promised` : `crews arrived ${Math.abs(eta.mean_error_min)} min earlier than promised`}, {eta.n} arrivals).</>}
          </p>
          <div className="split">
            <div><h3>By severity</h3><ul className="plain">{s.by_severity.map((r) => <li key={r.severity}><span>{r.severity}</span><b>{r.count}</b></li>)}</ul></div>
            <div><h3>By how it was reported</h3><ul className="plain">{s.by_source.map((r) => <li key={r.source}><span>{r.source}</span><b>{r.count}</b></li>)}</ul></div>
          </div>
        </>
      )}
    </section>
  );
}

function UsersTab({ api, data, run }) {
  const empty = { name: '', role: 'dispatcher', email: '', phone: '', password: '', link: '' };
  const [f, setF] = useState(empty);
  const [error, setError] = useState(null);
  const [resetFor, setResetFor] = useState(null);
  const [newPassword, setNewPassword] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value, ...(k === 'role' ? { link: '' } : {}) });

  const linkOptions = f.role === 'hospital' ? data.hospitals.map((h) => [h.id, h.name])
    : f.role === 'police' ? data.police.map((p) => [p.id, p.name])
      : f.role === 'ambulance' ? data.ambulances.map((a) => [a.id, a.plate_number]) : null;
  const linkKey = { hospital: 'hospital_id', police: 'police_unit_id', ambulance: 'ambulance_id' }[f.role];
  const linkedName = (u) => (u.hospital_id ? data.hospitals.find((h) => h.id === u.hospital_id)?.name
    : u.police_unit_id ? data.police.find((p) => p.id === u.police_unit_id)?.name
      : u.ambulance_id ? data.ambulances.find((a) => a.id === u.ambulance_id)?.plate_number : '') || '';

  async function submit(e) {
    e.preventDefault();
    if (!f.email.trim() && !f.phone.trim()) return setError('Give an email or a phone number to sign in with.');
    if (f.password.length < 8) return setError('The password needs at least 8 characters.');
    if (linkOptions && !f.link) return setError(`Choose which ${f.role === 'ambulance' ? 'ambulance' : f.role === 'police' ? 'police unit' : 'hospital'} this account belongs to.`);
    setError(null);
    const body = { name: f.name.trim(), role: f.role, password: f.password,
      ...(f.email.trim() ? { email: f.email.trim() } : {}), ...(f.phone.trim() ? { phone: f.phone.trim() } : {}), ...(linkKey ? { [linkKey]: f.link } : {}) };
    if (await run(() => api.createUser(body), `Account created for ${body.name}.`)) setF(empty);
    return undefined;
  }

  return (
    <section>
      <h2>Accounts</h2>
      <table className="adm-table">
        <thead><tr><th>Name</th><th>Role</th><th>Signs in with</th><th>Belongs to</th><th>Status</th><th /></tr></thead>
        <tbody>
          {data.users.map((u) => (
            <tr key={u.id}>
              <td>{u.name}</td><td>{u.role}</td><td>{u.email || u.phone}</td><td>{linkedName(u)}</td>
              <td><State active={u.is_active}>Active</State></td>
              <td className="adm-actions">
                <Toggle row={u} label={u.name} onChange={(v) => run(() => api.updateUser(u.id, { is_active: v }), `${u.name} ${v ? 'enabled' : 'disabled'}.`)} />
                {resetFor === u.id ? (
                  <span className="inline-form">
                    <input type="password" aria-label={`New password for ${u.name}`} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
                    <button className="btn" disabled={newPassword.length < 8} onClick={async () => { if (await run(() => api.updateUser(u.id, { password: newPassword }), `Password changed for ${u.name}.`)) { setResetFor(null); setNewPassword(''); } }}>Save</button>
                  </span>
                ) : <button className="btn btn--ghost" aria-label={`Reset password for ${u.name}`} onClick={() => { setResetFor(u.id); setNewPassword(''); }}>Reset password</button>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <form className="admin__form" onSubmit={submit} aria-label="New account">
        <h3>New account</h3>
        <label className="field">Name<input value={f.name} onChange={set('name')} required minLength={2} /></label>
        <label className="field">Role<select value={f.role} onChange={set('role')}>{ROLES.map((r) => <option key={r}>{r}</option>)}</select></label>
        {linkOptions && (
          <label className="field">{f.role === 'hospital' ? 'Hospital' : f.role === 'police' ? 'Police unit' : 'Ambulance'}
            <select value={f.link} onChange={set('link')}><option value="">Choose&hellip;</option>{linkOptions.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
          </label>
        )}
        <label className="field">Email<input type="email" value={f.email} onChange={set('email')} /></label>
        <label className="field">Phone<input type="tel" value={f.phone} onChange={set('phone')} placeholder="+263 77 123 4567" /></label>
        <label className="field">Password (8+ characters)<input type="password" value={f.password} onChange={set('password')} autoComplete="new-password" /></label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn btn--primary">Create account</button>
      </form>
    </section>
  );
}

function SimpleForm({ title, fields, onSubmit }) {
  const blank = Object.fromEntries(fields.map((f) => [f.key, '']));
  const [v, setV] = useState(blank);
  const [error, setError] = useState(null);
  async function submit(e) {
    e.preventDefault();
    try { setError(null); if (await onSubmit(v)) setV(blank); } catch (err) { setError(err.message); }
  }
  return (
    <form className="admin__form" onSubmit={submit} aria-label={title}>
      <h3>{title}</h3>
      {fields.map((f) => (
        <label key={f.key} className="field">{f.label}
          <input type={f.type || 'text'} step={f.type === 'number' ? 'any' : undefined} value={v[f.key]} required={f.required}
            onChange={(e) => setV({ ...v, [f.key]: e.target.value })} placeholder={f.placeholder} />
        </label>
      ))}
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn btn--primary">Add</button>
    </form>
  );
}

function AmbulancesTab({ api, data, run }) {
  return (
    <section>
      <h2>Ambulances</h2>
      <table className="adm-table">
        <thead><tr><th>Plate</th><th>Provider</th><th>State</th><th>Last position</th><th /></tr></thead>
        <tbody>
          {data.ambulances.map((a) => (
            <tr key={a.id}>
              <td>{a.plate_number}</td><td>{a.provider}</td>
              <td><State active={a.is_active}>{a.is_available ? 'Available' : 'On a job'}</State></td>
              <td>{a.location_updated_at ? `${ageLabel(a.location_updated_at, Date.now())} ago` : 'none'}</td>
              <td className="adm-actions"><Toggle row={a} label={a.plate_number} onChange={(v) => run(() => api.updateAmbulance(a.id, { is_active: v }), `${a.plate_number} ${v ? 'enabled' : 'disabled'}.`)} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      <SimpleForm title="New ambulance" fields={[{ key: 'plate_number', label: 'Number plate', required: true, placeholder: 'ADX-1005' }, { key: 'provider', label: 'Provider' }]}
        onSubmit={(v) => run(() => api.createAmbulance({ plate_number: v.plate_number.trim(), ...(v.provider.trim() ? { provider: v.provider.trim() } : {}) }), `Ambulance ${v.plate_number.trim()} added.`)} />
    </section>
  );
}

function PoliceTab({ api, data, run }) {
  return (
    <section>
      <h2>Police units</h2>
      <table className="adm-table">
        <thead><tr><th>Unit</th><th>Station</th><th>Coverage</th><th>State</th><th /></tr></thead>
        <tbody>
          {data.police.map((p) => (
            <tr key={p.id}>
              <td>{p.name}</td><td>{p.station}</td><td>{p.coverage_area}</td>
              <td><State active={p.is_active}>{p.is_available ? 'Available' : 'On a job'}</State></td>
              <td className="adm-actions"><Toggle row={p} label={p.name} onChange={(v) => run(() => api.updatePoliceUnit(p.id, { is_active: v }), `${p.name} ${v ? 'enabled' : 'disabled'}.`)} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      <SimpleForm title="New police unit" fields={[{ key: 'name', label: 'Unit name', required: true }, { key: 'station', label: 'Station' }, { key: 'coverage_area', label: 'Area it covers' }]}
        onSubmit={(v) => run(() => api.createPoliceUnit({ name: v.name.trim(), ...(v.station.trim() ? { station: v.station.trim() } : {}), ...(v.coverage_area.trim() ? { coverage_area: v.coverage_area.trim() } : {}) }), `${v.name.trim()} added.`)} />
    </section>
  );
}

function HospitalsTab({ api, data, run }) {
  return (
    <section>
      <h2>Hospitals</h2>
      <table className="adm-table">
        <thead><tr><th>Hospital</th><th>Phone</th><th>Trauma bays</th><th>State</th><th /></tr></thead>
        <tbody>
          {data.hospitals.map((h) => (
            <tr key={h.id}>
              <td>{h.name}</td><td>{h.contact_number}</td><td>{h.trauma_bays_free} free of {h.trauma_bays_total}</td>
              <td><State active={h.is_active}>Active</State></td>
              <td className="adm-actions"><Toggle row={h} label={h.name} onChange={(v) => run(() => api.updateHospital(h.id, { is_active: v }), `${h.name} ${v ? 'enabled' : 'disabled'}.`)} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      <SimpleForm title="New hospital"
        fields={[{ key: 'name', label: 'Name', required: true }, { key: 'lat', label: 'Latitude', type: 'number', required: true, placeholder: '-17.8292' }, { key: 'lng', label: 'Longitude', type: 'number', required: true, placeholder: '31.0522' },
          { key: 'contact_number', label: 'Phone' }, { key: 'trauma_bays_total', label: 'Trauma bays (total)', type: 'number' }, { key: 'trauma_bays_free', label: 'Trauma bays (free now)', type: 'number' }]}
        onSubmit={(v) => {
          const total = Number(v.trauma_bays_total || 0); const free = Number(v.trauma_bays_free || 0);
          if (free > total) throw new Error('Free bays cannot be more than the total.');
          return run(() => api.createHospital({ name: v.name.trim(), lat: Number(v.lat), lng: Number(v.lng), trauma_bays_total: total, trauma_bays_free: free, ...(v.contact_number.trim() ? { contact_number: v.contact_number.trim() } : {}) }), `${v.name.trim()} added.`);
        }} />
      <p className="muted">To find coordinates, right-click the place in Google Maps and copy the two numbers shown.</p>
    </section>
  );
}

const since = (iso) => { const a = ageLabel(iso, Date.now()); return a === 'just now' ? a : `${a} ago`; };

/** Confirm a switch. Going live offers to delete the practice incidents first (ticked by default). */
function SwitchDialog({ to, practice, onConfirm, onCancel }) {
  const [clear, setClear] = useState(practice > 0);
  const [busy, setBusy] = useState(false);
  const box = useDialog(onCancel);
  const live = to === 'live';
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    try { await onConfirm(clear); } finally { setBusy(false); }
  }
  return (
    <div className="scrim" role="presentation">
      <form ref={box} tabIndex={-1} className="dialog" role="dialog" aria-modal="true" aria-label={live ? 'Go live' : 'Switch to training'} onSubmit={submit}>
        <h2>{live ? 'Go live?' : 'Switch to training?'}</h2>
        {live ? (
          <ul className="mode-effects">
            <li>Every new report is real, and the nearest police unit is alerted.</li>
            <li>Push alerts and SMS are sent, where Firebase and Africa&rsquo;s Talking are set up.</li>
            <li>The training banner goes from every screen.</li>
          </ul>
        ) : (
          <ul className="mode-effects">
            <li>New reports become practice incidents, tagged on every screen.</li>
            <li>No push alert or SMS is sent to anyone.</li>
            <li>Real incidents already open stay on the board: finish them first.</li>
          </ul>
        )}
        {live && practice > 0 && (
          <label className="check">
            <input type="checkbox" checked={clear} onChange={(e) => setClear(e.target.checked)} />
            Delete the {practice} practice {practice === 1 ? 'incident' : 'incidents'} first
          </label>
        )}
        <div className="dialog__actions">
          <button type="button" className="btn btn--ghost" onClick={onCancel}>Cancel</button>
          <button className="btn btn--primary" disabled={busy}>{busy ? 'Switching…' : live ? 'Go live' : 'Switch to training'}</button>
        </div>
      </form>
    </div>
  );
}

function ModeTab({ api, onError, onNotice }) {
  const [s, setS] = useState(null);
  const [asking, setAsking] = useState(null); // 'live' | 'training' while the confirmation is open
  const [count, setCount] = useState(5);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api.serverMode().then(setS).catch(onError), [api, onError]);
  useEffect(() => { load(); }, [load]);

  async function act(fn, done) {
    setBusy(true);
    try { setS(await fn()); onNotice(done); } catch (e) { onError(e); } finally { setBusy(false); }
  }
  async function switchTo(to, clear) {
    try {
      const r = await api.setServerMode(to, clear);
      setS(r); setAsking(null);
      onNotice(to === 'live'
        ? `The server is live.${r.cleared ? ` ${r.cleared} practice ${r.cleared === 1 ? 'incident' : 'incidents'} deleted.` : ''}`
        : 'The server is in training mode.');
    } catch (e) { onError(e); }
  }

  if (!s) return <section><p className="muted">Loading&hellip;</p></section>;
  const training = s.mode === 'training';
  return (
    <section className="mode">
      <div className="admin__bar"><h2>Server mode</h2></div>
      <div className="mode__now">
        <span className={`mode__badge mode__badge--${s.mode}`}>{training ? 'Training' : 'Live'}</span>
        <p>{training
          ? 'New reports are practice incidents. Nobody is alerted and no SMS is sent, so it is safe to rehearse.'
          : 'Reports are real. Police units, crews and hospitals are alerted as they come in.'}
        {s.changed_by && <span className="muted"> Set by {s.changed_by}, {since(s.changed_at)}.</span>}</p>
        <button className={training ? 'btn btn--primary' : 'btn btn--ghost'} onClick={() => setAsking(training ? 'live' : 'training')}>
          {training ? 'Go live…' : 'Switch to training…'}
        </button>
      </div>

      <h3>Practice incidents</h3>
      <p className="muted">{s.practice_incidents
        ? `${s.practice_incidents} on the system, ${s.open_practice_incidents} still open. Live figures leave them out.`
        : 'None on the system.'}</p>
      <div className="admin__tools">
        {training && (
          <>
            <label className="field field--inline">How many
              <select value={count} onChange={(e) => setCount(Number(e.target.value))}>
                {[3, 5, 8].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
            <button className="btn btn--ghost" disabled={busy}
              onClick={() => act(() => api.loadPractice(count), `${count} practice incidents added around Harare.`)}>Load practice incidents</button>
          </>
        )}
        {s.practice_incidents > 0 && (
          <button className="btn btn--danger" disabled={busy}
            onClick={() => act(api.clearPractice, 'Practice incidents deleted. Their crews and units are free again.')}>Delete practice incidents</button>
        )}
      </div>
      {!training && <p className="muted">To load practice incidents, switch to training first: on a live server they would alert real units.</p>}
      {asking && <SwitchDialog to={asking} practice={s.practice_incidents} onConfirm={(clear) => switchTo(asking, clear)} onCancel={() => setAsking(null)} />}
    </section>
  );
}

export default function AdminConsole({ api, onError, onNotice }) {
  const [tab, setTab] = useState('summary');
  const [data, setData] = useState({ users: [], ambulances: [], police: [], hospitals: [] });
  const load = useCallback(async () => {
    try {
      const [users, ambulances, police, hospitals] = await Promise.all([api.adminUsers(), api.adminAmbulances(), api.adminPoliceUnits(), api.adminHospitals()]);
      setData({ users, ambulances, police, hospitals });
    } catch (e) { onError(e); }
  }, [api, onError]);
  useEffect(() => { load(); }, [load]);

  // Run a change, reload the lists, and say what happened. Returns true on success so forms know to clear.
  const run = async (fn, doneText) => {
    try { await fn(); await load(); onNotice(doneText); return true; } catch (e) { onError(e); return false; }
  };

  return (
    <div className="admin">
      <nav className="admin__tabs" role="tablist" aria-label="Administration">
        {TABS.map(([key, label]) => (
          <button key={key} role="tab" aria-selected={tab === key} className={tab === key ? 'tab tab--on' : 'tab'} onClick={() => setTab(key)}>{label}</button>
        ))}
      </nav>
      {tab === 'summary' && <SummaryTab api={api} onError={onError} />}
      {tab === 'users' && <UsersTab api={api} data={data} run={run} />}
      {tab === 'ambulances' && <AmbulancesTab api={api} data={data} run={run} />}
      {tab === 'police' && <PoliceTab api={api} data={data} run={run} />}
      {tab === 'hospitals' && <HospitalsTab api={api} data={data} run={run} />}
      {tab === 'mode' && <ModeTab api={api} onError={onError} onNotice={onNotice} />}
    </div>
  );
}
