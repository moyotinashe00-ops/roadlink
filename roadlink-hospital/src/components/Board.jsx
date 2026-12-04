import { useEffect, useMemo, useRef, useState } from 'react';
import { groupBoard } from '../lib/board.js';
import { chime } from '../lib/alert.js';
import { useBoard, useNow } from '../lib/hooks.js';
import { loadMuted, saveMuted } from '../lib/session.js';
import IncidentCard from './IncidentCard.jsx';
import DoneRow from './DoneRow.jsx';
import CapacityPanel from './CapacityPanel.jsx';
import TimelineDrawer from './TimelineDrawer.jsx';
import ChangePassword from './ChangePassword.jsx';
import ThemeToggle from './ThemeToggle.jsx';
import Icon from './Icon.jsx';
import Logo from './Logo.jsx';

const LIVE_LABEL = { online: 'Live', connecting: 'Connecting…', offline: 'Reconnecting, refreshing every 15 s' };

export default function Board({ api, baseUrl, session, onLogout }) {
  const [muted, setMuted] = useState(loadMuted);
  const [newIds, setNewIds] = useState(() => new Set());
  const [busyId, setBusyId] = useState(null);
  const [toast, setToast] = useState(null);
  const [timelineFor, setTimelineFor] = useState(null);
  const [hospital, setHospital] = useState(null);
  const [changingPassword, setChangingPassword] = useState(false);
  const [training, setTraining] = useState(false); // a practice server: the patients on the board are not real
  const now = useNow();
  // Ask until the server answers: on a free host the first request can fail while the server wakes up.
  useEffect(() => {
    let on = true; let timer;
    const ask = (tries) => Promise.resolve(api.health()).catch(() => null).then((h) => {
      if (!on) return;
      if (h) setTraining(Boolean(h.training)); else if (tries > 0) timer = setTimeout(() => ask(tries - 1), 10000);
    });
    ask(12);
    return () => { on = false; clearTimeout(timer); };
  }, [api]);

  const mutedRef = useRef(muted);
  useEffect(() => { mutedRef.current = muted; saveMuted(muted); }, [muted]);

  const { board, live, loading, error, refresh } = useBoard({
    api, baseUrl, token: session.token, onAuthLost: onLogout,
    onIncoming: (inc) => {
      if (!mutedRef.current) chime();
      setNewIds((s) => new Set(s).add(inc.id));
      setTimeout(() => setNewIds((s) => { const n = new Set(s); n.delete(inc.id); return n; }), 8000);
    },
    // An administrator switched the server: follow at once, without a reload.
    onMode: (m) => {
      setTraining(Boolean(m.training));
      setToast(m.training ? 'The server is now in training mode: new patients are practice only.' : 'The server is now live: incoming patients are real.');
    },
    onCapacity: () => loadHospital.current?.(),
  });

  const loadHospital = useRef(null);
  loadHospital.current = () => api.hospitals()
    .then((list) => setHospital(list.find((h) => h.id === session.user.hospital_id) || null))
    .catch((e) => setToast(e.message));
  useEffect(() => { loadHospital.current(); }, [api, session.user.hospital_id]);

  const groups = useMemo(() => groupBoard(board.incidents), [board.incidents]);

  useEffect(() => {
    document.title = groups.incoming.length ? `(${groups.incoming.length}) Incoming: RoadLink Hospital` : 'RoadLink Hospital';
  }, [groups.incoming.length]);

  // Holding or giving back a bay changes the free count, so the capacity panel is reloaded after every action.
  async function act(fn, id, done) {
    setBusyId(id);
    try { await fn(); await refresh(); loadHospital.current(); if (done) setToast(done); } catch (e) { setToast(e.message); } finally { setBusyId(null); }
  }

  const card = (i, idx) => (
    <IncidentCard
      key={i.id} incident={i} index={idx} now={now} isNew={newIds.has(i.id)} busy={busyId === i.id}
      freeBays={hospital ? hospital.trauma_bays_free : undefined}
      onAcknowledge={(id, reserve) => act(() => api.acknowledge(id, reserve), id)}
      onAdmit={(id) => act(() => api.admit(id), id)}
      onReserveBay={(id) => act(() => api.reserveBay(id), id)}
      onDivert={(id, reason) => act(() => api.divert(id, reason), id, `${i.reference_number}: dispatch has been told you cannot take this patient.`)}
      onTimeline={setTimelineFor}
    />
  );

  return (
    <div className="shell">
      <header className="top">
        <div className="top__id">
          <Logo part="hospital" className="top__mark" />
          <div>
            <h1>{hospital ? hospital.name : session.user.name}</h1>
            <p>RoadLink emergency intake</p>
          </div>
        </div>
        <div className="top__tools">
          <span className={`pill pill--${live}`} role="status"><i />{LIVE_LABEL[live]}</span>
          <button className="btn btn--ghost" onClick={() => setMuted(!muted)} aria-pressed={muted}><Icon name={muted ? 'mute' : 'sound'} />{muted ? 'Sound off' : 'Sound on'}</button>
          <ThemeToggle />
          <button className="btn btn--ghost" onClick={() => setChangingPassword(true)}><Icon name="key" />Password</button>
          <button className="btn btn--ghost" onClick={onLogout}><Icon name="out" />Sign out</button>
        </div>
      </header>

      {training && <p className="training">Training mode: new patients are practice only. Nobody is on the way.</p>}

      {changingPassword && (
        <ChangePassword api={api} onCancel={() => setChangingPassword(false)}
          onDone={() => { setChangingPassword(false); setToast('Password changed.'); }} />
      )}

      {(toast || error) && (
        <div className="toast" role="alert">
          <span>{toast || error}</span>
          <button className="link" onClick={() => setToast(null)}>Dismiss</button>
        </div>
      )}

      <div className="layout">
        <aside className="side">
          {hospital && <CapacityPanel api={api} hospital={hospital} onError={setToast} />}
          <section className="panel tally" aria-label="Today">
            <h2 className="panel__title">On the board</h2>
            <p><strong>{groups.incoming.length}</strong> inbound</p>
            <p><strong>{groups.preparing.length}</strong> preparing</p>
          </section>
        </aside>

        <main className="columns">
          <section className="col" aria-label="Incoming">
            <h2 className="col__title">Incoming <b>{groups.incoming.length}</b></h2>
            {loading && <p className="muted">Loading…</p>}
            {!loading && groups.incoming.length === 0 && <p className="empty">No patients inbound. This board updates the moment dispatch notifies you.</p>}
            {groups.incoming.map(card)}
          </section>

          <section className="col" aria-label="Preparing">
            <h2 className="col__title">Preparing <b>{groups.preparing.length}</b></h2>
            {!loading && groups.preparing.length === 0 && <p className="empty">Acknowledged patients appear here until they are received.</p>}
            {groups.preparing.map(card)}
          </section>

          <section className="col col--done" aria-label="Recently received">
            <h2 className="col__title">Recently received</h2>
            {groups.done.length === 0 && <p className="empty">Nothing yet.</p>}
            <ul className="donelist">{groups.done.map((i) => <DoneRow key={i.id} incident={i} onTimeline={setTimelineFor} />)}</ul>
          </section>
        </main>
      </div>

      {timelineFor && <TimelineDrawer api={api} incident={timelineFor} onClose={() => setTimelineFor(null)} />}
    </div>
  );
}
