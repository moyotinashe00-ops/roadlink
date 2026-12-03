#!/usr/bin/env node
/**
 * Latency trial: measures how long the steps that matter in an emergency take on a running RoadLink Core, and
 * prints the median (p50), the 90th percentile (p90) and the worst case for each. Use it for the evaluation chapter
 * of the project report, and again on the deployed server to compare.
 *
 *   npm run trial:latency                          # 20 rounds against http://localhost:3000
 *   ROADLINK_URL=https://api.example.org TRIAL_ROUNDS=50 npm run trial:latency -- --out trial.json
 *
 * Each round:
 *   1. a citizen report is posted                        report_api        (HTTP round trip)
 *   2. the dispatch console's socket hears about it      report_to_desk    (from the moment the report was sent)
 *   3. the dispatcher assigns ambulance ADX-1001         assign_api
 *   4. the crew's socket hears it has been assigned      assign_to_crew    (from the moment the dispatcher clicked)
 *   5. the dispatcher reloads the open-incident list     list_open
 * and the incident is then closed as cancelled, so the trial leaves nothing open behind it.
 *
 * Needs the seed accounts (npm run db:seed) and socket.io-client (a dev dependency: npm install). Run it on a
 * training or test server, never a live one: it creates real incidents and alerts the seeded crew's phone unless
 * TRAINING_MODE is on. Reports are spread 1.1 km apart so the duplicate check never merges them. Citizen reports
 * are rate-limited per address (REPORT_RATE_LIMIT_PER_MIN, 60 by default): for more than about 55 rounds, raise it
 * on the trial server.
 */
const { performance } = require('node:perf_hooks');
const fs = require('node:fs');
const { io } = require('socket.io-client');

const BASE = (process.env.ROADLINK_URL || 'http://localhost:3000').replace(/\/$/, '');
const PASSWORD = process.env.SEED_PASSWORD || 'ChangeMe123!';
const ROUNDS = Math.max(1, Number(process.env.TRIAL_ROUNDS) || 20);
const outIdx = process.argv.indexOf('--out');
const OUT = outIdx > -1 ? process.argv[outIdx + 1] : null;
const START = { lat: -17.70, lng: 30.95 }; // north-west Harare, away from the seeded demo incidents

async function api(method, path, { token, body } = {}) {
  const t0 = performance.now();
  const res = await fetch(`${BASE}/api/v1${path}`, {
    method,
    headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const ms = performance.now() - t0;
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${data?.error?.message || ''}`);
  return { data, ms };
}

const login = async (identifier) => (await api('POST', '/auth/login', { body: { identifier, password: PASSWORD } })).data;

function connect(token) {
  return new Promise((resolve, reject) => {
    const s = io(BASE, { auth: { token }, transports: ['websocket'], forceNew: true });
    s.once('connect', () => resolve(s));
    s.once('connect_error', (e) => reject(new Error(`socket: ${e.message}`)));
  });
}

/**
 * Remembers when each incident first reached a socket (optionally only once `ready(incident)` holds). Recording
 * every event, rather than waiting for one, catches an event that arrives before the HTTP response that caused it.
 */
function recorder(socket, ready = () => true) {
  const first = new Map();
  const waiting = new Map();
  const on = (p) => {
    const inc = p && p.incident;
    if (!inc || first.has(inc.id) || !ready(inc)) return;
    const t = performance.now();
    first.set(inc.id, t);
    const w = waiting.get(inc.id);
    if (w) { waiting.delete(inc.id); w(t); }
  };
  ['incident:new', 'incident:update'].forEach((e) => socket.on(e, on));
  return (id, ms = 10000) => (first.has(id) ? Promise.resolve(first.get(id)) : new Promise((resolve, reject) => {
    const timer = setTimeout(() => { waiting.delete(id); reject(new Error(`incident ${id} never reached the socket within ${ms} ms`)); }, ms);
    waiting.set(id, (t) => { clearTimeout(timer); resolve(t); });
  }));
}

function stats(values) {
  const v = [...values].sort((a, b) => a - b);
  const q = (p) => { const i = (v.length - 1) * p; const lo = Math.floor(i); return v[lo] + (v[Math.ceil(i)] - v[lo]) * (i - lo); };
  return { n: v.length, p50: q(0.5), p90: q(0.9), max: v[v.length - 1] };
}

async function main() {
  const health = (await (await fetch(`${BASE}/health`)).json().catch(() => ({}))) || {};
  const desk = await login('dispatcher@roadlink.zw');
  const crew = await login('ambulance1@roadlink.zw');
  const ambulanceId = crew.user.ambulance_id;
  if (!ambulanceId) throw new Error('ambulance1@roadlink.zw is not linked to an ambulance; run npm run db:seed');
  const [deskSock, crewSock] = await Promise.all([connect(desk.token), connect(crew.token)]);
  const deskSaw = recorder(deskSock);
  const crewSaw = recorder(crewSock, (inc) => inc.assignment?.ambulance?.ambulance_id === ambulanceId);

  const m = { report_api: [], report_to_desk: [], assign_api: [], assign_to_crew: [], list_open: [] };
  console.log(`RoadLink latency trial: ${ROUNDS} rounds (plus 1 warm-up) against ${BASE}${health.training ? ' (training server)' : ''}`);
  try {
    // One extra round first, not counted: the first request also pays for connection set-up and query planning.
    for (let i = 0; i <= ROUNDS; i += 1) {
      const at = { lat: START.lat - 0.01 * (i % 10), lng: START.lng + 0.01 * Math.floor(i / 10) };
      // 1 and 2: the report, and the moment the desk sees it.
      const t0 = performance.now();
      const created = await api('POST', '/incidents', { body: { lat: at.lat, lng: at.lng, severity: 'serious', victim_count: 1, description: `Latency trial ${i + 1}` } });
      const id = created.data.id;
      m.report_api.push(created.ms);
      m.report_to_desk.push((await deskSaw(id)) - t0);

      // 3 and 4: assignment, and the moment the crew's phone (socket) hears it.
      const t1 = performance.now();
      const assigned = await api('POST', `/incidents/${id}/ambulance`, { token: desk.token, body: { ambulance_id: ambulanceId } });
      m.assign_api.push(assigned.ms);
      m.assign_to_crew.push((await crewSaw(id)) - t1);

      // 5: the list the console loads on start and after reconnecting.
      m.list_open.push((await api('GET', '/incidents?status=open&limit=100', { token: desk.token })).ms);

      await api('POST', `/incidents/${id}/close`, { token: desk.token, body: { outcome: 'cancelled', note: 'Latency trial' } });
      process.stdout.write('.');
    }
  } finally {
    deskSock.close();
    crewSock.close();
  }
  process.stdout.write('\n\n');
  Object.values(m).forEach((v) => v.shift()); // drop the warm-up round

  const rows = Object.entries(m).map(([k, v]) => ({ step: k, ...stats(v) }));
  const fmt = (x) => `${x.toFixed(1).padStart(7)} ms`;
  console.log(`${'step'.padEnd(16)}${'n'.padStart(4)}${'p50'.padStart(11)}${'p90'.padStart(11)}${'max'.padStart(11)}`);
  for (const r of rows) console.log(`${r.step.padEnd(16)}${String(r.n).padStart(4)}${fmt(r.p50)}${fmt(r.p90)}${fmt(r.max)}`);
  if (OUT) {
    fs.writeFileSync(OUT, `${JSON.stringify({ base: BASE, rounds: ROUNDS, at: new Date().toISOString(), node: process.version, results: rows, raw: m }, null, 2)}\n`);
    console.log(`\nSaved to ${OUT}`);
  }
}

main().catch((e) => { console.error(`\nTrial failed: ${e.message}`); process.exit(1); });
