// Round 3: dispatcher notes and the shift handover, presence at the desk, a hospital per additional crew, SMS
// follow-ups to the reporter, the printable incident report and training mode.
const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers');
const sms = require('../src/services/sms');

let srv; let T;
const api = () => srv.request;
const base = '/api/v1/incidents';

before(async () => { await h.resetDb(); srv = await h.startServer(); T = await h.loginAll(srv.request); });
after(async () => { await srv.close(); await h.pool.end(); });

const report = async (at, extra = {}) => {
  const r = await api().post(base).send({ lat: at.lat, lng: at.lng, victim_count: 2, severity: 'critical', description: 'Round 3', ...extra });
  assert.equal(r.status, 201);
  return r.body.id;
};
const phoned = async (at, phone) => {
  const r = await api().post(base).set(h.auth(T.dispatcher)).send({ lat: at.lat, lng: at.lng, victim_count: 1, severity: 'serious', reporter_phone: phone, location_accuracy: 'approximate' });
  assert.equal(r.status, 201);
  return r.body.id;
};
const close = (id, outcome = 'cancelled') => api().post(`${base}/${id}/close`).set(h.auth(T.dispatcher)).send({ outcome });
const hospitalId = async (name) => (await api().get('/api/v1/hospitals').set(h.auth(T.dispatcher))).body.hospitals.find((x) => x.name === name).id;
const ambulanceId = async (plate) => (await api().get('/api/v1/ambulances').set(h.auth(T.dispatcher))).body.ambulances.find((a) => a.plate_number === plate).id;

// ---------------------------------------------------------------------------
describe('dispatcher notes and the shift handover', () => {
  let id;
  before(async () => { id = await report({ lat: -17.81, lng: 31.04 }); });

  test('a dispatcher adds a plain note and a follow-up; the board row counts open follow-ups', async () => {
    let r = await api().post(`${base}/${id}/notes`).set(h.auth(T.dispatcher)).send({ body: 'Caller says a child is in the back seat' });
    assert.equal(r.status, 201);
    r = await api().post(`${base}/${id}/notes`).set(h.auth(T.dispatcher)).send({ body: 'Call the caller back in 10 min', follow_up: true });
    assert.equal(r.status, 201);
    assert.equal(r.body.notes.length, 2);
    assert.equal(r.body.notes[1].follow_up, true);
    assert.equal(r.body.notes[1].author, 'Dispatcher One');
    const d = (await api().get(`${base}/${id}`).set(h.auth(T.dispatcher))).body;
    assert.equal(d.open_followups, 1);
  });

  test('the timeline records that a note was added, never its text; police cannot read notes', async () => {
    const tl = (await api().get(`${base}/${id}/timeline`).set(h.auth(T.dispatcher))).body.timeline;
    const added = tl.filter((e) => e.event === 'dispatch_note_added');
    assert.equal(added.length, 2);
    assert.ok(added.every((e) => !String(e.note || '').includes('child') && !String(e.note || '').includes('Call the caller')));
    assert.equal((await api().get(`${base}/${id}/notes`).set(h.auth(T.police1))).status, 403);
  });

  test('the handover lists open incidents and every follow-up still to do, until it is ticked off', async () => {
    let hv = (await api().get('/api/v1/analytics/handover').set(h.auth(T.dispatcher))).body;
    assert.ok(hv.open.some((i) => i.id === id));
    const fu = hv.followups.find((f) => f.incident_id === id);
    assert.ok(fu);
    assert.equal(fu.body, 'Call the caller back in 10 min');

    const done = await api().patch(`${base}/${id}/notes/${fu.id}`).set(h.auth(T.dispatcher)).send({ done: true });
    assert.equal(done.status, 200);
    assert.ok(done.body.notes.find((n) => n.id === fu.id).done_at);
    hv = (await api().get('/api/v1/analytics/handover').set(h.auth(T.dispatcher))).body;
    assert.ok(!hv.followups.some((f) => f.id === fu.id));
    assert.equal((await api().get(`${base}/${id}`).set(h.auth(T.dispatcher))).body.open_followups, 0);
  });

  test('a follow-up can still be added and ticked off after the incident closes', async () => {
    assert.equal((await close(id)).status, 200);
    const r = await api().post(`${base}/${id}/notes`).set(h.auth(T.dispatcher)).send({ body: 'Send the report to ZRP', follow_up: true });
    assert.equal(r.status, 201);
    const hv = (await api().get('/api/v1/analytics/handover').set(h.auth(T.dispatcher))).body;
    assert.ok(hv.followups.some((f) => f.incident_id === id && f.status === 'closed'));
  });
});

// ---------------------------------------------------------------------------
describe('presence at the dispatch desk', () => {
  test('a dispatcher sees which incident another console has open, and it clears on disconnect', async () => {
    const id = await report({ lat: -17.80, lng: 31.06 });
    const a = await h.connectSocket(srv.url, T.dispatcher);
    const b = await h.connectSocket(srv.url, T.admin);
    try {
      const seen = h.waitFor(b, 'presence', (p) => p.viewers.some((v) => v.incident_id === id));
      a.emit('viewing', id);
      const p = await seen;
      assert.equal(p.viewers.find((v) => v.incident_id === id).name, 'Dispatcher One');
      const gone = h.waitFor(b, 'presence', (q) => !q.viewers.some((v) => v.incident_id === id));
      a.close();
      await gone;
    } finally { a.close(); b.close(); }
    await close(id);
  });

  test('field crews never receive presence', async () => {
    const crew = await h.connectSocket(srv.url, T.amb1);
    try { assert.equal(await h.expectSilence(crew, 'presence', 300), true); } finally { crew.close(); }
  });
});

// ---------------------------------------------------------------------------
describe('a hospital for each additional crew', () => {
  let id; let parirenyatwa; let central; let amb2;

  before(async () => {
    id = await report(h.CBD);
    parirenyatwa = await hospitalId('Parirenyatwa Group of Hospitals');
    central = await hospitalId('Harare Central Hospital');
    amb2 = await ambulanceId('ADX-1002');
    assert.equal((await api().post(`${base}/${id}/ambulance`).set(h.auth(T.dispatcher)).send({})).status, 200);
    assert.equal((await api().post(`${base}/${id}/hospital`).set(h.auth(T.dispatcher)).send({ hospital_id: central })).status, 200);
    assert.equal((await api().post(`${base}/${id}/ambulances`).set(h.auth(T.dispatcher)).send({ ambulance_id: amb2 })).status, 201);
  });
  after(async () => { await close(id); });

  test('dispatch sends the additional crew to another hospital, which sees that patient as its own', async () => {
    const live = await h.connectSocket(srv.url, T.hosp1); // Parirenyatwa
    try {
      const pushed = h.waitFor(live, 'incident:update', (p) => p.incident.id === id && p.event === 'hospital_notified');
      const r = await api().post(`${base}/${id}/ambulances/${amb2}/hospital`).set(h.auth(T.dispatcher)).send({ hospital_id: parirenyatwa });
      assert.equal(r.status, 200);
      assert.equal(r.body.assignment.extra_ambulances[0].hospital.name, 'Parirenyatwa Group of Hospitals');
      assert.equal(r.body.assignment.hospital.name, 'Harare Central Hospital'); // the lead is unchanged
      assert.ok(r.body.eta_minutes >= 1);
      const ev = await pushed;
      assert.equal(ev.incident.assignment.hospital.name, 'Parirenyatwa Group of Hospitals');
      assert.equal(ev.incident.assignment.ambulance.plate_number, 'ADX-1002');
    } finally { live.close(); }

    const list = (await api().get(base).set(h.auth(T.hosp1))).body.incidents;
    const mine = list.find((i) => i.id === id);
    assert.ok(mine, 'on the second hospital\'s board');
    assert.equal(mine.assignment.hospital.state, 'notified');
    assert.equal(mine.assignment.hospital.role, 'additional');

    const crew = (await api().get(`${base}/${id}`).set(h.auth(T.amb2))).body;
    assert.equal(crew.assignment.hospital.name, 'Parirenyatwa Group of Hospitals');
  });

  test('the second hospital acknowledges with a bay and admits; the lead hospital and the headline are untouched', async () => {
    const free = async () => (await h.pool.query('SELECT trauma_bays_free FROM hospitals WHERE id = $1', [parirenyatwa])).rows[0].trauma_bays_free;
    const before = await free();
    const ack = await api().post(`${base}/${id}/hospital/acknowledge`).set(h.auth(T.hosp1)).send({ reserve_bay: true });
    assert.equal(ack.status, 200);
    assert.equal(ack.body.assignment.hospital.state, 'acknowledged');
    assert.equal(ack.body.assignment.hospital.bay_reserved, true);
    assert.equal(await free(), before - 1);

    const adm = await api().post(`${base}/${id}/hospital/admit`).set(h.auth(T.hosp1));
    assert.equal(adm.status, 200);
    assert.equal(adm.body.assignment.hospital.state, 'admitted');
    const d = (await api().get(`${base}/${id}`).set(h.auth(T.dispatcher))).body;
    assert.notEqual(d.status, 'admitted');
    assert.equal(d.assignment.hospital.state, 'notified');
    assert.equal(d.assignment.extra_ambulances[0].hospital.state, 'admitted');
    const tl = (await api().get(`${base}/${id}/timeline`).set(h.auth(T.dispatcher))).body.timeline;
    assert.ok(tl.some((e) => e.event === 'patient_admitted' && /ADX-1002/.test(e.note || '')));
  });

  test('a hospital with no patient on the incident is still refused', async () => {
    const other = await report({ lat: -17.84, lng: 31.03 });
    assert.equal((await api().post(`${base}/${other}/hospital/acknowledge`).set(h.auth(T.hosp1))).status, 403);
    await close(other);
  });

  test('closing returns a bay held for an additional crew\'s patient who never arrived', async () => {
    const x = await report({ lat: -17.79, lng: 31.05 });
    await api().post(`${base}/${x}/ambulance`).set(h.auth(T.dispatcher)).send({});
    const extra = (await api().post(`${base}/${x}/ambulances`).set(h.auth(T.dispatcher)).send({})).body.added.ambulance_id;
    await api().post(`${base}/${x}/ambulances/${extra}/hospital`).set(h.auth(T.dispatcher)).send({ hospital_id: parirenyatwa });
    const free = async () => (await h.pool.query('SELECT trauma_bays_free FROM hospitals WHERE id = $1', [parirenyatwa])).rows[0].trauma_bays_free;
    const before = await free();
    assert.equal((await api().post(`${base}/${x}/hospital/reserve-bay`).set(h.auth(T.hosp1))).status, 200);
    assert.equal(await free(), before - 1);
    assert.equal((await close(x, 'no_transport')).status, 200);
    assert.equal(await free(), before);
  });
});

// ---------------------------------------------------------------------------
describe('SMS follow-ups to the reporter', () => {
  test('a phoned-in reporter is texted when an ambulance is sent and when the incident closes', async () => {
    sms.outbox.length = 0;
    const id = await phoned({ lat: -17.85, lng: 31.06 }, '+263771112233');
    await api().post(`${base}/${id}/ambulance`).set(h.auth(T.dispatcher)).send({});
    await new Promise((r) => setTimeout(r, 50));
    const first = sms.outbox.find((m) => m.to === '+263771112233');
    assert.ok(first);
    assert.match(first.message, /ambulance is on the way/);
    await close(id);
    await new Promise((r) => setTimeout(r, 50));
    assert.ok(sms.outbox.some((m) => m.to === '+263771112233' && /is now closed/.test(m.message)));
  });

  test('an app report (no phone) sends nothing', async () => {
    sms.outbox.length = 0;
    const id = await report({ lat: -17.86, lng: 31.07 });
    await api().post(`${base}/${id}/ambulance`).set(h.auth(T.dispatcher)).send({});
    await close(id);
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(sms.outbox.length, 0);
  });
});

// ---------------------------------------------------------------------------
describe('the printable incident report', () => {
  test('dispatch gets the full report; the assigned police unit gets it without vitals or notes; a hospital is refused', async () => {
    const id = await report({ lat: -17.8270, lng: 31.0560 });
    const adx1001 = await ambulanceId('ADX-1001');
    const sent = await api().post(`${base}/${id}/ambulance`).set(h.auth(T.dispatcher)).send({ ambulance_id: adx1001 });
    assert.equal(sent.status, 200);
    await api().post(`${base}/${id}/ambulance/vitals`).set(h.auth(T.amb1)).send({ pulse_bpm: 101 });
    await api().post(`${base}/${id}/notes`).set(h.auth(T.dispatcher)).send({ body: 'Private <b>desk</b> note' });

    const d = await api().get(`${base}/${id}/report`).set(h.auth(T.dispatcher));
    assert.equal(d.status, 200);
    assert.match(d.headers['content-type'], /text\/html/);
    assert.match(d.text, /Incident RL-/);
    assert.match(d.text, /Patient vitals/);
    assert.match(d.text, /Private &lt;b&gt;desk&lt;\/b&gt; note/); // escaped, never raw HTML

    const unit = (await api().get(`${base}/${id}`).set(h.auth(T.dispatcher))).body.assignment.police;
    const officer = unit.name === 'ZRP Harare Central Traffic' ? T.police1 : T.police2;
    const p = await api().get(`${base}/${id}/report`).set(h.auth(officer));
    assert.equal(p.status, 200);
    assert.doesNotMatch(p.text, /Patient vitals/);
    assert.doesNotMatch(p.text, /desk/);
    assert.equal((await api().get(`${base}/${id}/report`).set(h.auth(T.hosp1))).status, 403);
    await close(id);
  });
});

// ---------------------------------------------------------------------------
describe('training mode', () => {
  after(() => { h.config.trainingMode = false; });

  test('health says so, and no SMS goes out', async () => {
    h.config.trainingMode = true;
    const r = await api().get('/health');
    assert.equal(r.body.training, true);
    assert.equal(await sms.sendSms('+263770000000', 'test'), false);
    h.config.trainingMode = false;
    assert.equal((await api().get('/health')).body.training, undefined);
  });
});
