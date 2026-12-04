import { io } from 'socket.io-client';

/**
 * Live feed from RoadLink Core. Dispatchers receive every incident and every vehicle position.
 *   onEvent    { incident, event, isNew }   a new or changed incident
 *   onResource { kind, id, lat, lng, at }   an ambulance or police unit moved
 *   onCapacity ()                           a hospital changed its trauma-bay numbers
 *   onStatus   'online' | 'offline' | 'expired'
 *   onPresence [{ user_id, name, incident_id }]  who at the desk has which incident open
 *   onMode     { mode, training }        an administrator switched the server between training and live
 *   onRemoved  [incident ids]            incidents deleted (practice incidents cleared before going live)
 * Returns { close, setViewing(incidentId | null) }.
 */
export function connectRealtime({ baseUrl, token, onEvent, onResource = () => {}, onCapacity = () => {}, onStatus, onPresence = () => {}, onMode = () => {}, onRemoved = () => {} }) {
  const socket = io(baseUrl, { auth: { token }, reconnectionDelayMax: 5000 });

  socket.on('connect', () => onStatus('online'));
  socket.on('disconnect', () => onStatus('offline'));
  socket.on('connect_error', (err) => onStatus(err && err.message === 'unauthorized' ? 'expired' : 'offline'));
  socket.on('auth:expired', () => onStatus('expired'));

  socket.on('incident:new', (p) => onEvent({ incident: p.incident, event: p.event, isNew: true }));
  socket.on('incident:update', (p) => onEvent({ incident: p.incident, event: p.event, isNew: false }));
  socket.on('resource:location', (p) => onResource(p));
  socket.on('hospital:capacity', () => onCapacity());
  socket.on('presence', (p) => onPresence((p && p.viewers) || []));
  socket.on('mode', (p) => { if (p && typeof p.training === 'boolean') onMode(p); });
  socket.on('incidents:removed', (p) => onRemoved((p && p.ids) || []));

  let viewing = null;
  // Re-announce what this console has open after a reconnect (the server forgets on disconnect).
  socket.on('connect', () => { if (viewing && socket.emit) socket.emit('viewing', viewing); });
  return {
    close: () => socket.close(),
    setViewing: (incidentId) => { viewing = incidentId || null; if (socket.emit) socket.emit('viewing', viewing); },
  };
}
