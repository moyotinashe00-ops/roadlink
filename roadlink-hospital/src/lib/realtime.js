import { io } from 'socket.io-client';

/**
 * Live feed from RoadLink Core. The server only sends this hospital the incidents assigned to it.
 * onEvent receives { kind: 'upsert', incident, event } or { kind: 'remove', id }.
 * onStatus receives 'online' | 'offline' | 'expired'.
 * onMode receives { mode, training } when an administrator switches the server between live and training.
 * onCapacity is called when bay counts may have changed without an incident event (practice incidents deleted).
 */
export function connectRealtime({ baseUrl, token, onEvent, onStatus, onMode, onCapacity }) {
  const socket = io(baseUrl, { auth: { token }, reconnectionDelayMax: 5000 });

  socket.on('connect', () => onStatus('online'));
  socket.on('disconnect', () => onStatus('offline'));
  socket.on('connect_error', (err) => onStatus(err && err.message === 'unauthorized' ? 'expired' : 'offline'));
  socket.on('auth:expired', () => onStatus('expired'));

  const upsert = (p) => onEvent({ kind: 'upsert', incident: p.incident, event: p.event });
  socket.on('incident:new', upsert);
  socket.on('incident:update', upsert);
  socket.on('incident:unassigned', (p) => onEvent({ kind: 'remove', id: p.incident_id }));
  socket.on('incidents:removed', (p) => (p && Array.isArray(p.ids) ? p.ids : []).forEach((id) => onEvent({ kind: 'remove', id })));
  socket.on('mode', (p) => onMode?.(p || {}));
  socket.on('hospital:capacity', () => onCapacity?.());

  return { close: () => socket.close() };
}
