// December 2026 upgrades: several ambulances per incident, hospital bay reservation and diversion, road-routing ETAs,
// database-backed rate limits, SMS reporting, response-time analytics and accident hotspots.
const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const express = require('express');
const supertest = require('supertest');
const h = require('./helpers');
const { PostgresStore, limiter } = require('../src/middleware/rateLimit');
const { parseSms } = require('../src/routes/sms');
const geo = require('../src/services/geo');

let srv; let T;
const api = () => srv.request;
const base = '/api/v1/incidents';

before(async () => { await h.resetDb(); srv = await h.startServer(); T = await h.loginAll(srv.request); });
after(async () => { await srv.close(); await h.pool.end(); });

const report = async (at = h.CBD, extra = {}) => {
  const r = await api().post(base).send({ lat: at.lat, lng: at.lng, victim_count: 3, severity: 'critical', description: 'Upgrade test', ...extra });
  assert.equal(r.status, 201);
  return r.body.id;
};
const ambulances = async () => (await api().get('/api/v1/ambulances').set(h.auth(T.dispatcher))).body.ambulances;
const plateId = async (plate) => (await ambulances()).find((a) => a.plate_number === plate).id;
const hospitalByName = async (name) => (await api().get('/api/v1/hospitals').set(h.auth(T.dispatcher))).body.hospitals.find((x) => x.name === name);
const close = (id, outcome = 'cancelled') => api().post(`${base}/${id}/close`).set(h.auth(T.dispatcher)).send({ outcome });

// ---------------------------------------------------------------------------
describe('more than one ambulance per incident', () => {
  let id; let amb2Id;

  before(async () => {
    id = await report();
    amb2Id = await plateId('ADX-1002');
  });

  test('an extra ambulance needs a lead ambulance first', async () => {
    const r = await api().post(`${base}/${id}/ambulances`).set(h.auth(T.dispatcher)).send({ ambulance_id: amb2Id });
    assert.equal(r.status, 409);
    assert.equal(r.body.error.code, 'NO_LEAD_AMBULANCE');
  });

  test('the dispatcher sends a lead and then an extra crew; both are listed with their own state', async () => {
    const lead = await api().post(`${base}/${id}/ambulance`).set(h.auth(T.dispatcher)).send({});
    assert.equal(lead.status, 200);
    assert.equal(lead.body.assignment.ambulance.plate_number, 'ADX-1001');
    assert.equal(lead.body.assignment.ambulance.role, 'lead');

    const extra = await api().post(`${base}/${id}/ambulances`).set(h.auth(T.dispatcher)).send({ ambulance_id: amb2Id });
    assert.equal(extra.status, 201);
    assert.equal(extra.body.added.plate_number, 'ADX-1002');
    assert.ok(extra.body.added.eta_minutes >= 1);
    assert.equal(extra.body.assignment.extra_ambulances.length, 1);
    assert.equal(extra.body.assignment.extra_ambulances[0].state, 'assigned');
    assert.equal((await ambulances()).find((a) => a.id === amb2Id).is_available, false);
  });

  test('the same ambulance cannot be added twice', async () => {
    const r = await api().post(`${base}/${id}/ambulances`).set(h.auth(T.dispatcher)).send({ ambulance_id: amb2Id });
    assert.equal(r.status, 409);
    assert.equal(r.body.error.code, 'AMBULANCE_UNAVAILABLE');
  });

  test('the extra crew sees the job as its own, in its list and in the detail view', async () => {
    const one = await api().get(`${base}/${id}`).set(h.auth(T.amb2));
    assert.equal(one.status, 200);
    assert.equal(one.body.assignment.ambulance.plate_number, 'ADX-1002');
    assert.equal(one.body.assignment.ambulance.role, 'additional');
    assert.equal(one.body.assignment.lead_ambulance.plate_number, 'ADX-1001');
    assert.equal(one.body.reporter_phone, undefined);

    const list = await api().get(base).set(h.auth(T.amb2));
    assert.ok(list.body.incidents.some((i) => i.id === id));
  });

  test('each crew moves through its own states; the first on scene moves the citizen headline', async () => {
    const live = await h.connectSocket(srv.url, T.amb2);
    try {
      const seen = h.waitFor(live, 'incident:update', (p) => p.incident.id === id && p.event === 'ambulance_en_route');
      const r = await api().post(`${base}/${id}/ambulance/status`).set(h.auth(T.amb2)).send({ status: 'enRoute' });
      assert.equal(r.status, 200);
      assert.equal(r.body.assignment.ambulance.state, 'enRoute');
      assert.equal(r.body.assignment.lead_ambulance.state, 'assigned');
      // The live update to this crew describes this crew.
      assert.equal((await seen).incident.assignment.ambulance.plate_number, 'ADX-1002');
    } finally { live.close(); }

    await api().post(`${base}/${id}/ambulance/status`).set(h.auth(T.amb2)).send({ status: 'onScene' });
    const d = (await api().get(`${base}/${id}`).set(h.auth(T.dispatcher))).body;
    assert.equal(d.status, 'ambulanceOnScene');
    assert.equal(d.assignment.ambulance.state, 'assigned'); // the lead crew has not moved
    assert.equal(d.assignment.extra_ambulances[0].state, 'onScene');

    const back = await api().post(`${base}/${id}/ambulance/status`).set(h.auth(T.amb2)).send({ status: 'enRoute' });
    assert.equal(back.status, 409);
  });

  test('the extra crew can record vitals', async () => {
    const r = await api().post(`${base}/${id}/ambulance/vitals`).set(h.auth(T.amb2)).send({ pulse_bpm: 110 });
    assert.equal(r.status, 200);
    assert.equal(r.body.latest_vitals.pulse_bpm, 110);
  });

  test('standing an extra crew down frees it and removes its access', async () => {
    const r = await api().delete(`${base}/${id}/ambulances/${amb2Id}`).set(h.auth(T.dispatcher));
    assert.equal(r.status, 200);
    assert.equal(r.body.assignment.extra_ambulances.length, 0);
    assert.equal((await ambulances()).find((a) => a.id === amb2Id).is_available, true);
    assert.equal((await api().get(`${base}/${id}`).set(h.auth(T.amb2))).status, 403);
    const events = (await api().get(`${base}/${id}/timeline`).set(h.auth(T.dispatcher))).body.timeline.map((e) => e.event);
    assert.ok(events.includes('extra_ambulance_assigned'));
    assert.ok(events.includes('extra_ambulance_released'));
  });

  test('closing the incident frees every extra crew', async () => {
    const add = await api().post(`${base}/${id}/ambulances`).set(h.auth(T.dispatcher)).send({ ambulance_id: amb2Id });
    assert.equal(add.status, 201);
    assert.equal((await close(id)).status, 200);
    const fleet = await ambulances();
    assert.equal(fleet.find((a) => a.id === amb2Id).is_available, true);
    assert.equal(fleet.find((a) => a.plate_number === 'ADX-1001').is_available, true);
    const { rows } = await h.pool.query('SELECT count(*)::int AS n FROM incident_extra_ambulances WHERE incident_id = $1 AND released_at IS NULL', [id]);
    assert.equal(rows[0].n, 0);
  });
});

// ---------------------------------------------------------------------------
describe('hospital handover: reserving a bay and turning a patient away', () => {
  let id; let central; let parirenyatwa;

  before(async () => {
    id = await report({ lat: -17.835, lng: 31.045 });
    central = await hospitalByName('Harare Central Hospital');
    parirenyatwa = await hospitalByName('Parirenyatwa Group of Hospitals');
    assert.equal((await api().post(`${base}/${id}/ambulance`).set(h.auth(T.dispatcher)).send({})).status, 200);
    assert.equal((await api().post(`${base}/${id}/hospital`).set(h.auth(T.dispatcher)).send({ hospital_id: central.id })).status, 200);
  });

  const freeBays = async (hid) => (await h.pool.query('SELECT trauma_bays_free FROM hospitals WHERE id = $1', [hid])).rows[0].trauma_bays_free;

  test('acknowledging with reserve_bay takes one bay off the free count; the crew sees "bay ready"', async () => {
    const before = await freeBays(central.id);
    const r = await api().post(`${base}/${id}/hospital/acknowledge`).set(h.auth(T.hosp2)).send({ reserve_bay: true });
    assert.equal(r.status, 200);
    assert.equal(r.body.assignment.hospital.bay_reserved, true);
    assert.equal(await freeBays(central.id), before - 1);
    const crew = (await api().get(`${base}/${id}`).set(h.auth(T.amb1))).body;
    assert.equal(crew.assignment.hospital.bay_reserved, true);
    assert.equal((await api().post(`${base}/${id}/hospital/reserve-bay`).set(h.auth(T.hosp2))).body.error.code, 'ALREADY_RESERVED');
  });

  test('acknowledging without a body still works (older portals)', async () => {
    const other = await report({ lat: -17.80, lng: 31.03 });
    await api().post(`${base}/${other}/hospital`).set(h.auth(T.dispatcher)).send({ hospital_id: central.id });
    const r = await api().post(`${base}/${other}/hospital/acknowledge`).set(h.auth(T.hosp2));
    assert.equal(r.status, 200);
    assert.equal(r.body.assignment.hospital.bay_reserved, false);
    await close(other);
  });

  test('turning the patient away gives the bay back and tells dispatch why', async () => {
    const before = await freeBays(central.id);
    const r = await api().post(`${base}/${id}/hospital/divert`).set(h.auth(T.hosp2)).send({ reason: 'CT scanner down' });
    assert.equal(r.status, 200);
    assert.equal(r.body.assignment.hospital.state, 'diverted');
    assert.equal(r.body.assignment.hospital.bay_reserved, false);
    assert.equal(await freeBays(central.id), before + 1);
    const d = (await api().get(`${base}/${id}`).set(h.auth(T.dispatcher))).body;
    assert.equal(d.assignment.hospital.note, 'CT scanner down');
    // A diverted hospital cannot then admit.
    assert.equal((await api().post(`${base}/${id}/hospital/admit`).set(h.auth(T.hosp2))).status, 409);
  });

  test('dispatch picks another hospital; a bay held there is returned if the patient never arrives', async () => {
    const r = await api().post(`${base}/${id}/hospital`).set(h.auth(T.dispatcher)).send({ hospital_id: parirenyatwa.id });
    assert.equal(r.status, 200);
    assert.equal(r.body.assignment.hospital.state, 'notified');
    assert.equal(r.body.assignment.hospital.note, null);
    const before = await freeBays(parirenyatwa.id);
    assert.equal((await api().post(`${base}/${id}/hospital/reserve-bay`).set(h.auth(T.hosp1))).status, 200);
    assert.equal(await freeBays(parirenyatwa.id), before - 1);
    assert.equal((await close(id, 'no_transport')).status, 200);
    assert.equal(await freeBays(parirenyatwa.id), before);
  });

  test('no bay can be reserved when none is free', async () => {
    const other = await report({ lat: -17.79, lng: 31.02 });
    await api().post(`${base}/${other}/hospital`).set(h.auth(T.dispatcher)).send({ hospital_id: central.id });
    await h.pool.query('UPDATE hospitals SET trauma_bays_free = 0 WHERE id = $1', [central.id]);
    const r = await api().post(`${base}/${other}/hospital/reserve-bay`).set(h.auth(T.hosp2));
    assert.equal(r.status, 409);
    assert.equal(r.body.error.code, 'NO_FREE_BAY');
    await h.pool.query('UPDATE hospitals SET trauma_bays_free = 3 WHERE id = $1', [central.id]);
    await close(other);
  });
});

// ---------------------------------------------------------------------------
describe('road-routing ETAs (OSRM) with a safe fallback', () => {
  let osrm; let osrmUrl; let mode = 'ok';

  before(async () => {
    // A stand-in OSRM: every route takes 600 s (10 min) before the traffic factor.
    osrm = http.createServer((req, res) => {
      if (mode === 'down') { res.writeHead(500); return res.end(); }
      const u = new URL(req.url, 'http://x');
      res.setHeader('Content-Type', 'application/json');
      if (u.pathname.startsWith('/route/')) return res.end(JSON.stringify({ code: 'Ok', routes: [{ duration: 600 }] }));
      const n = u.searchParams.get('sources').split(';').length;
      return res.end(JSON.stringify({ code: 'Ok', durations: Array.from({ length: n }, () => [600]) }));
    });
    await new Promise((r) => osrm.listen(0, r));
    osrmUrl = `http://127.0.0.1:${osrm.address().port}`;
  });
  after(async () => { h.config.routingUrl = ''; await new Promise((r) => osrm.close(r)); });

  test('with ROUTING_URL set, assignment and recommendations use road times (x traffic factor)', async () => {
    h.config.routingUrl = osrmUrl;
    geo._routeCache.clear();
    const id = await report({ lat: -17.86, lng: 31.03 });
    const recs = (await api().get(`${base}/${id}/recommendations`).set(h.auth(T.dispatcher))).body;
    assert.ok(recs.ambulances.length > 0);
    for (const a of recs.ambulances) { assert.equal(a.eta_source, 'road'); assert.equal(a.eta_minutes, 13); } // 600 s x 1.3
    assert.equal(recs.hospitals[0].eta_source, 'road');
    const r = await api().post(`${base}/${id}/ambulance`).set(h.auth(T.dispatcher)).send({});
    assert.equal(r.body.eta_minutes, 13);
    assert.equal(r.body.assignment.ambulance.eta_source, 'road');
    await close(id);
  });

  test('when the routing server fails, the straight-line estimate is used and labelled', async () => {
    h.config.routingUrl = osrmUrl;
    mode = 'down';
    geo._routeCache.clear();
    const id = await report({ lat: -17.87, lng: 31.02 });
    const r = await api().post(`${base}/${id}/ambulance`).set(h.auth(T.dispatcher)).send({});
    assert.equal(r.status, 200);
    assert.equal(r.body.eta_source, 'estimate');
    assert.ok(r.body.eta_minutes >= 1);
    mode = 'ok';
    await close(id);
  });

  test('without ROUTING_URL nothing changes (estimate)', async () => {
    h.config.routingUrl = '';
    const out = await geo.routeMinutes({ lat: -17.8, lng: 31 }, { lat: -17.81, lng: 31.01 }, 1500);
    assert.deepEqual(out, { minutes: geo.estimateMinutes(1500), source: 'estimate' });
  });
});

// ---------------------------------------------------------------------------
describe('rate limits kept in the database', () => {
  test('the counter counts, survives a "restart" (a new store) and resets after its window', async () => {
    const a = new PostgresStore('t1'); a.init({ windowMs: 400 });
    await a.resetKey('ip');
    assert.equal((await a.increment('ip')).totalHits, 1);
    assert.equal((await a.increment('ip')).totalHits, 2);
    const b = new PostgresStore('t1'); b.init({ windowMs: 400 }); // a second server process, or a restart
    assert.equal((await b.increment('ip')).totalHits, 3);
    await new Promise((r) => setTimeout(r, 500));
    assert.equal((await b.increment('ip')).totalHits, 1);
    await b.decrement('ip');
    assert.equal((await b.get('ip')).totalHits, 0);
  });

  test('two server processes share one limit', async () => {
    await h.pool.query("DELETE FROM rate_limit_hits WHERE key LIKE 'shared:%'");
    const appFor = () => {
      const app = express();
      app.get('/', limiter('shared', { windowMs: 60000, limit: 3 }), (req, res) => res.send('ok'));
      return supertest(app);
    };
    const one = appFor(); const two = appFor();
    assert.equal((await one.get('/')).status, 200);
    assert.equal((await two.get('/')).status, 200);
    assert.equal((await one.get('/')).status, 200);
    assert.equal((await two.get('/')).status, 429); // fourth request overall
  });
});

// ---------------------------------------------------------------------------
describe('SMS reporting', () => {
  const areas = [
    { name: 'Mbare', lat: -17.861, lng: 31.044 }, { name: 'Mbare Musika', lat: -17.86, lng: 31.04 },
    { name: 'Harare CBD', lat: -17.829, lng: 31.052 },
  ];

  test('free-text messages are read loosely', () => {
    assert.deepEqual(parseSms('', areas), { kind: 'help' });
    assert.deepEqual(parseSms('HELP', areas), { kind: 'help' });
    assert.deepEqual(parseSms('accident somewhere', areas), { kind: 'no_area' });
    const a = parseSms('ACCIDENT Mbare Musika 4 people, one dead', areas);
    assert.equal(a.area.name, 'Mbare Musika');
    assert.equal(a.victims, 4);
    assert.equal(a.severity, 'fatal');
    const b = parseSms('crash in harare cbd, driver unconscious', areas);
    assert.equal(b.area.name, 'Harare CBD');
    assert.equal(b.victims, 1);
    assert.equal(b.severity, 'critical');
    assert.equal(parseSms('mbare accident', areas).severity, 'serious'); // unknown wording -> serious
  });

  test('a valid SMS creates an approximate-location incident with the sender as reporter', async () => {
    const r = await api().post('/api/v1/sms?key=test-ussd-secret').type('form')
      .send({ from: '+263771234567', to: '12345', text: 'ACCIDENT Eastlea 2 bleeding' });
    assert.equal(r.status, 200);
    assert.match(r.body.reply, /ref RL-/);
    const d = (await api().get(`${base}/${r.body.incident.id}`).set(h.auth(T.dispatcher))).body;
    assert.equal(d.source, 'sms');
    assert.equal(d.location_accuracy, 'approximate');
    assert.equal(d.location_label, 'Eastlea');
    assert.equal(d.victim_count, 2);
    assert.equal(d.severity, 'serious');
    assert.equal(d.reporter_phone, '+263771234567');
    await close(d.id);
  });

  test('an unclear SMS gets instructions and creates nothing; a bad key is refused', async () => {
    const r = await api().post('/api/v1/sms?key=test-ussd-secret').type('form').send({ from: '+263771234567', text: 'help me please' });
    assert.equal(r.status, 200);
    assert.equal(r.body.incident, null);
    assert.match(r.body.reply, /could not tell where/);
    assert.equal((await api().post('/api/v1/sms?key=nope').type('form').send({ text: 'ACCIDENT Eastlea' })).status, 403);
  });
});

// ---------------------------------------------------------------------------
describe('analytics: response times, CSV export and hotspots', () => {
  test('response times give count, average, median and 90th percentile per stage', async () => {
    const id = await report({ lat: -17.80, lng: 31.04 });
    await api().post(`${base}/${id}/ambulance`).set(h.auth(T.dispatcher)).send({});
    await api().post(`${base}/${id}/ambulance/status`).set(h.auth(T.amb1)).send({ status: 'enRoute' });
    await api().post(`${base}/${id}/ambulance/status`).set(h.auth(T.amb1)).send({ status: 'onScene' });
    const r = await api().get('/api/v1/analytics/response-times').set(h.auth(T.dispatcher));
    assert.equal(r.status, 200);
    assert.ok(r.body.total_incidents > 0);
    const assigned = r.body.intervals.find((x) => x.key === 'report_to_ambulance_assigned');
    assert.ok(assigned.n >= 1);
    for (const k of ['avg_s', 'p50_s', 'p90_s']) assert.equal(typeof assigned[k], 'number');
    assert.ok(r.body.eta_accuracy.n >= 1);
    assert.ok(Array.isArray(r.body.by_severity));
    assert.equal((await api().get('/api/v1/analytics/response-times').set(h.auth(T.police1))).status, 403);
    await close(id);
  });

  test('the CSV export has a header and one line per incident', async () => {
    const r = await api().get('/api/v1/analytics/incidents.csv').set(h.auth(T.admin));
    assert.equal(r.status, 200);
    assert.match(r.headers['content-type'], /text\/csv/);
    const lines = r.text.trim().split('\n');
    assert.ok(lines[0].startsWith('reference_number,created_at'));
    assert.ok(lines.length > 1);
  });

  test('incidents close together form one hotspot; false alarms are left out', async () => {
    const spot = { lat: -17.95, lng: 31.10 };
    const ids = [];
    for (let k = 0; k < 3; k += 1) {
      const id = await report({ lat: spot.lat + k * 0.0003, lng: spot.lng });
      ids.push(id);
      await close(id, k === 2 ? 'false_alarm' : 'cancelled'); // closing first stops the next one merging into it
    }
    const r = await api().get('/api/v1/analytics/hotspots?days=1&radius_m=300&min_count=2').set(h.auth(T.dispatcher));
    assert.equal(r.status, 200);
    const near = r.body.hotspots.find((x) => Math.abs(x.lat - spot.lat) < 0.003 && Math.abs(x.lng - spot.lng) < 0.003);
    assert.ok(near, 'a hotspot near the repeated crashes');
    assert.equal(near.count, 2);
    assert.equal(near.critical, 2);
  });
});
