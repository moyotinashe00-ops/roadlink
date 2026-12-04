import { useEffect, useMemo, useRef, useState } from 'react';
import { needsAction, splitBoard } from '../lib/board.js';
import { chime } from '../lib/alert.js';
import ChangePassword from './ChangePassword.jsx';
import { SEVERITY } from '../lib/format.js';
import { useConsole, useNow } from '../lib/hooks.js';
import { loadMuted, saveMuted } from '../lib/session.js';
import AdminConsole from './AdminConsole.jsx';
import CloseDialog from './CloseDialog.jsx';
import IncidentList from './IncidentList.jsx';
import IncidentPanel from './IncidentPanel.jsx';
import MapView from './MapView.jsx';
import NewReportPanel from './NewReportPanel.jsx';
import HandoverDialog from './HandoverDialog.jsx';
import ThemeToggle from './ThemeToggle.jsx';
import WallBoard from './WallBoard.jsx';
import Icon from './Icon.jsx';
import Logo from './Logo.jsx';

const onWall = () => typeof window !== 'undefined' && window.location.hash === '#wall';

export default function Console({ api, baseUrl, session, onLogout }) {
  const now = useNow(15000);
  const [muted, setMuted] = useState(loadMuted);
  const mutedRef = useRef(muted);
  mutedRef.current = muted;

  const [view, setView] = useState('dispatch'); // 'dispatch' | 'admin' (administrators only)
  const isAdmin = session.user.role === 'admin';
  const [tab, setTab] = useState('open');
  const [selectedId, setSelectedId] = useState(null);
  const [creating, setCreating] = useState(false);
  const [picked, setPicked] = useState(null);
  const [closing, setClosing] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [notice, setNotice] = useState(null); // { kind: 'new' | 'ok' | 'error', text }
  const [hotspots, setHotspots] = useState(null); // null = black-spot layer off
  const [handover, setHandover] = useState(false);
  const [wall, setWall] = useState(onWall); // the read-only wall-screen board (#wall in the address)
  const [training, setTraining] = useState(false); // training mode: practice incidents, no real unit is alerted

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
  useEffect(() => {
    const sync = () => setWall(onWall());
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);
  const openWall = () => { window.location.hash = 'wall'; setWall(true); };
  const exitWall = useRef(() => { if (window.location.hash === '#wall') window.history.replaceState(null, '', window.location.pathname + window.location.search); setWall(false); }).current;

  const { board, fleet, live, loading, error, refresh, upsert, presence, setViewing } = useConsole({
    api, baseUrl, token: session.token, onAuthLost: onLogout,
    onAmbulanceOverdue: (i) => {
      if (!mutedRef.current) chime();
      setNotice({ kind: 'error', text: `${i.reference_number} still has no ambulance. Assign one, or close it if none is needed.` });
    },
    onNewIncident: (i) => {
      if (!mutedRef.current) chime();
      setNotice({ kind: 'new', text: `New ${(SEVERITY[i.severity] || SEVERITY.minor).label.toLowerCase()} report ${i.reference_number}` });
    },
    // An administrator switched the server (here or on another console): every screen follows at once.
    onMode: ({ training: on }) => {
      setTraining(on);
      setNotice({ kind: 'ok', text: on ? 'The server is now in training mode.' : 'The server is now live: new reports are real.' });
    },
  });

  const { open, closed } = useMemo(() => splitBoard(board), [board]);
  const selected = selectedId ? board.byId[selectedId] : null;
  // The open incident was deleted (practice incidents cleared): move on to the next one.
  useEffect(() => { if (selectedId && !loading && !board.byId[selectedId]) setSelectedId(null); }, [selectedId, loading, board]);
  const attention = open.filter(needsAction).length;

  // First load: put the most urgent incident in front of the dispatcher without waiting for a click.
  useEffect(() => { if (!selectedId && !creating && open.length) setSelectedId(open[0].id); }, [open, selectedId, creating]);
  // Tell the other dispatchers which incident this console has open (and who else has it open).
  useEffect(() => { setViewing(view === 'dispatch' && !creating ? selectedId : null); }, [selectedId, creating, view, setViewing]);
  const viewers = useMemo(() => {
    const others = presence.filter((p) => p.user_id !== session.user.id);
    return others.reduce((m, p) => ({ ...m, [p.incident_id]: [...(m[p.incident_id] || []), p.name] }), {});
  }, [presence, session.user.id]);
  useEffect(() => { if (notice && notice.kind !== 'error') { const t = setTimeout(() => setNotice(null), 6000); return () => clearTimeout(t); } return undefined; }, [notice]);

  const onError = useRef((e) => setNotice({ kind: 'error', text: e.message })).current;
  const onNotice = useRef((text) => setNotice({ kind: 'ok', text })).current;

  const mapIncidents = useMemo(() => (selected && selected.status === 'closed' ? [...open, selected] : open), [open, selected]);

  async function sendReport(body) {
    const created = await api.createReport(body);
    setCreating(false); setPicked(null);
    await refresh();
    setSelectedId(created.id); setTab('open');
    setNotice({ kind: 'ok', text: `Report ${created.reference_number} sent. The nearest police unit is alerted.` });
  }

  async function closeIncident(outcome, note) {
    try {
      upsert(await api.close(selected.id, outcome, note));
      setClosing(false);
      setNotice({ kind: 'ok', text: `${selected.reference_number} closed.` });
    } catch (e) { onError(e); }
  }

  async function toggleHotspots() {
    if (hotspots) return setHotspots(null);
    try {
      const spots = await api.hotspots(90);
      setHotspots(spots);
      if (!spots.length) setNotice({ kind: 'ok', text: 'No repeated crash spots in the last 90 days.' });
    } catch (e) { onError(e); }
    return undefined;
  }

  function toggleMute() { const m = !muted; setMuted(m); saveMuted(m); }
  const bannerText = notice ? notice.text : error;

  if (wall) return <WallBoard open={open} now={now} live={live} onExit={exitWall} />;

  return (
    <div className="console">
      <a className="skip" href="#board">Skip to the incident board</a>
      {training && <p className="training" role="status">Training mode: new reports are practice incidents. No real unit is alerted and no SMS is sent.</p>}
      <header className="top">
        <div className="top__id">
          <Logo part="dispatch" className="top__mark" />
          <div><h1>RoadLink <span>Dispatch</span></h1><p><span>{session.user.name}</span> <span className="top__role">{session.user.role}</span></p></div>
        </div>
        <div className="top__stats" aria-label="Summary">
          <span className="stat"><b>{open.length}</b> open</span>
          <span className={attention ? 'stat stat--alert' : 'stat'}><b>{attention}</b> need action</span>
        </div>
        <div className="top__tools">
          <span className={`pill pill--${live === 'connecting' ? 'connecting' : live}`}><i />{live === 'online' ? 'Live' : live === 'connecting' ? 'Connecting' : 'Offline, polling'}</span>
          {isAdmin && (
            <button className="btn btn--ghost" aria-pressed={view === 'admin'} onClick={() => setView(view === 'admin' ? 'dispatch' : 'admin')}><Icon name="admin" />{view === 'admin' ? 'Back to dispatch' : 'Admin'}</button>
          )}
          <button className="btn btn--primary" onClick={() => { setView('dispatch'); setCreating(true); setPicked(null); setSelectedId(null); }} disabled={creating && view === 'dispatch'}><Icon name="plus" />New report</button>
          <button className="btn btn--ghost" onClick={() => setHandover(true)}><Icon name="handover" />Handover</button>
          <button className="btn btn--ghost" onClick={openWall}><Icon name="wall" />Wall view</button>
          <button className="btn btn--ghost" onClick={toggleMute} aria-pressed={muted}><Icon name={muted ? 'mute' : 'sound'} />{muted ? 'Sound off' : 'Sound on'}</button>
          <ThemeToggle />
          <button className="btn btn--ghost" onClick={() => setChangingPassword(true)}><Icon name="key" />Password</button>
          <button className="btn btn--ghost" onClick={onLogout}><Icon name="out" />Sign out</button>
        </div>
      </header>

      {bannerText && (
        <div className={`banner banner--${notice ? notice.kind : 'error'}`} role={notice && notice.kind === 'error' || !notice ? 'alert' : 'status'}>
          <span>{bannerText}</span>
          <button className="link" onClick={() => (notice ? setNotice(null) : refresh())}>{notice ? 'Dismiss' : 'Retry'}</button>
        </div>
      )}

      {view === 'admin' ? (
        <main className="console__admin"><AdminConsole api={api} onError={onError} onNotice={onNotice} /></main>
      ) : (
      <main className="console__body">
        <IncidentList open={open} closed={closed} tab={tab} onTab={setTab} selectedId={selectedId} onSelect={(id) => { setCreating(false); setSelectedId(id); }} now={now} viewers={viewers} />
        <MapView incidents={mapIncidents} fleet={fleet} selectedId={selectedId} onSelect={(id) => { setCreating(false); setSelectedId(id); }}
          pickMode={creating} picked={picked} onPick={setPicked} hotspots={hotspots} onToggleHotspots={toggleHotspots} />
        <aside className="console__side">
          {creating ? (
            <NewReportPanel picked={picked} onCancel={() => { setCreating(false); setPicked(null); }} onSubmit={sendReport} />
          ) : selected ? (
            <IncidentPanel api={api} incident={selected} now={now} onUpdated={upsert} onCloseRequest={() => setClosing(true)} onError={onError}
              alsoOpenBy={viewers[selected.id] || []} />
          ) : (
            <p className="empty">{loading ? 'Loading\u2026' : 'Select an incident, or press New report to enter one a caller phoned in.'}</p>
          )}
        </aside>
      </main>
      )}

      {changingPassword && (
        <ChangePassword api={api} onCancel={() => setChangingPassword(false)}
          onDone={() => { setChangingPassword(false); setNotice({ kind: 'ok', text: 'Password changed.' }); }} />
      )}
      {closing && selected && <CloseDialog incident={selected} onConfirm={closeIncident} onCancel={() => setClosing(false)} />}
      {handover && (
        <HandoverDialog api={api} now={now} onError={onError} onClose={() => setHandover(false)}
          onOpenIncident={(id) => { setHandover(false); setView('dispatch'); setCreating(false); setTab(board.byId[id] && board.byId[id].status === 'closed' ? 'closed' : 'open'); setSelectedId(id); }} />
      )}
    </div>
  );
}
