// The Live / Training switch: an administrator changes the mode while the server runs, practice incidents are tagged,
// kept apart from real ones and cleared in one step, and every screen hears about it at once.
const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers');
const sms = require('../src/services/sms');
const mode = require('../src/services/mode');

let srv; let T;
const api = () => srv.request;
const base = '/api/v1/incidents';
const admin = () => h.auth(T.admin);
const setMode = (m, extra = {}) => api().put('/api/v1/admin/mode').set(admin()).send({ mode: m, ...extra });

before(async () => { await h.resetDb(); srv = await h.startServer(); T = await h.loginAll(srv.request); });
after(async () => { h.config.trainingMode = false; await srv.close(); await h.pool.end(); });

const report = async (at, extra = {}) => {
  const r = await api().post(base).send({ lat: at.lat, lng: at.lng, victim_count: 1, severity: 'serious', description: 'Mode test', ...extra });
  assert.equal(r.status, 201);
  return r.body;
};
const get = async (id) => api().get(`${base}/${id}`).set(h.auth(T.dispatcher));

describe('the server mode', () => {
  test('only an administrator can read or change it; a new test server starts live', async () => {
    const r = await api().get('/api/v1/admin/mode').set(admin());
    assert.equal(r.status, 200);
    assert.equal(r.body.mode, 'live');
    assert.equal(r.body.practice_incidents, 0);
    assert.equal((await api().get('/api/v1/admin/mode').set(h.auth(T.dispatcher))).status, 403);
    assert.equal((await api().put('/api/v1/admin/mode').set(h.auth(T.dispatcher)).send({ mode: 'training' })).status, 403);
    assert.equal((await setMode('rehearsal')).status, 400);
  });

  test('switching to training takes effect at once: status, banner event, and who changed it', async () => {
    const sock = await h.connectSocket(srv.url, T.hosp1); // any screen, not only the desk
    try {
      const heard = h.waitFor(sock, 'mode', (p) => p.mode === 'training');
      const r = await setMode('training');
      assert.equal(r.status, 200);
      assert.equal(r.body.mode, 'training');
      assert.equal(r.body.changed, true);
      assert.equal(r.body.changed_by, 'System Admin');
      assert.deepEqual(await heard, { mode: 'training', training: true });
      assert.equal((await api().get('/api/v1/status')).body.training, true);
      assert.equal((await api().get('/health')).body.training, true);
    } finally { sock.close(); }
  });

  test('the choice is saved: a restart (reload from the database) keeps it', async () => {
    h.config.trainingMode = false; // as if TRAINING_MODE were off in the environment
    assert.equal(await mode.load(), 'training');
    assert.equal(h.config.trainingMode, true);
  });
});

describe('practice incidents', () => {
  let practiceId; let ambulanceId; let freeBefore; let hospitalId;

  test('a report made in training mode is a practice incident; loading samples adds more', async () => {
    const inc = await report({ lat: -17.80, lng: 31.00 }, { reporter_phone: undefined });
    practiceId = inc.id;
    assert.equal((await get(practiceId)).body.is_practice, true);
    const r = await api().post('/api/v1/admin/practice-incidents').set(admin()).send({ count: 3 });
    assert.equal(r.status, 201);
    assert.equal(r.body.created.length, 3);
    assert.equal(r.body.practice_incidents, 4);
    for (const c of r.body.created) assert.equal((await get(c.id)).body.is_practice, true);
  });

  test('clearing frees the crew and the held trauma bay, and tells every screen which incidents went', async () => {
    let r = await api().post(`${base}/${practiceId}/ambulance`).set(h.auth(T.dispatcher)).send({});
    assert.equal(r.status, 200);
    ambulanceId = r.body.assignment.ambulance.ambulance_id;
    const hospitals = async () => (await api().get('/api/v1/hospitals').set(h.auth(T.dispatcher))).body.hospitals;
    hospitalId = (await hospitals()).find((x) => x.name.startsWith('Parirenyatwa')).id; // hospital1's desk
    r = await api().post(`${base}/${practiceId}/hospital`).set(h.auth(T.dispatcher)).send({ hospital_id: hospitalId });
    assert.equal(r.status, 200);
    freeBefore = (await hospitals()).find((x) => x.id === hospitalId).trauma_bays_free;
    r = await api().post(`${base}/${practiceId}/hospital/acknowledge`).set(h.auth(T.hosp1)).send({ reserve_bay: true });
    assert.equal(r.status, 200);
    assert.equal((await hospitals()).find((x) => x.id === hospitalId).trauma_bays_free, freeBefore - 1);
    const ambulances = async () => (await api().get('/api/v1/ambulances').set(h.auth(T.dispatcher))).body.ambulances;
    assert.equal((await ambulances()).find((a) => a.id === ambulanceId).is_available, false);

    const sock = await h.connectSocket(srv.url, T.dispatcher);
    try {
      const gone = h.waitFor(sock, 'incidents:removed', (p) => p.ids.includes(practiceId));
      r = await api().delete('/api/v1/admin/practice-incidents').set(admin());
      assert.equal(r.status, 200);
      assert.equal(r.body.cleared, 4);
      assert.equal(r.body.practice_incidents, 0);
      assert.equal((await gone).ids.length, 4);
    } finally { sock.close(); }
    assert.equal((await get(practiceId)).status, 404);
    assert.equal((await ambulances()).find((a) => a.id === ambulanceId).is_available, true);
    assert.equal((await hospitals()).find((x) => x.id === hospitalId).trauma_bays_free, freeBefore);
  });

  test('going live can clear practice incidents in the same step', async () => {
    const r1 = await api().post('/api/v1/admin/practice-incidents').set(admin()).send({ count: 2 });
    assert.equal(r1.status, 201);
    const r = await setMode('live', { clear_practice: true });
    assert.equal(r.status, 200);
    assert.equal(r.body.mode, 'live');
    assert.equal(r.body.cleared, 2);
    assert.equal(r.body.practice_incidents, 0);
    assert.equal((await api().get('/api/v1/status')).body.training, undefined);
  });

  test('in live mode samples are refused (they would alert real units) and reports are real', async () => {
    const r = await api().post('/api/v1/admin/practice-incidents').set(admin()).send({});
    assert.equal(r.status, 409);
    const inc = await report({ lat: -17.70, lng: 30.90 });
    assert.equal((await get(inc.id)).body.is_practice, false);
  });
});

describe('practice incidents kept after going live', () => {
  const spot = { lat: -17.75, lng: 31.12 };
  let practice;

  before(async () => {
    await setMode('training');
    const r = await api().post(base).set(h.auth(T.dispatcher))
      .send({ lat: spot.lat, lng: spot.lng, victim_count: 1, severity: 'minor', reporter_phone: '+263 77 111 2222', location_accuracy: 'approximate' });
    assert.equal(r.status, 201);
    practice = r.body.id;
    await setMode('live'); // kept on purpose this time
  });

  test('a real report at the same spot is never merged into the practice incident', async () => {
    const real = await report(spot);
    assert.notEqual(real.id, practice);
    assert.equal((await get(real.id)).body.is_practice, false);
    assert.equal((await get(practice)).body.report_count, 1);
  });

  test('closing it sends no SMS to its practice caller, even on a live server', async () => {
    const before = sms.outbox.length;
    const r = await api().post(`${base}/${practice}/close`).set(h.auth(T.dispatcher)).send({ outcome: 'cancelled' });
    assert.equal(r.status, 200);
    assert.ok(!sms.outbox.slice(before).some((m) => m.to.replace(/\s/g, '') === '+263771112222'));
  });

  test('live figures leave practice incidents out; training figures count only them', async () => {
    const live = (await api().get('/api/v1/admin/reports/summary').set(admin())).body;
    await setMode('training');
    const training = (await api().get('/api/v1/admin/reports/summary').set(admin())).body;
    await setMode('live');
    assert.equal(training.total_incidents, 1); // the one practice incident
    assert.ok(live.total_incidents >= 2);
    const csv = (await api().get('/api/v1/analytics/incidents.csv').set(admin())).text;
    const rows = csv.trim().split('\n').length - 1;
    assert.equal(rows, live.total_incidents);
  });
});

describe('incidents saved before the switch existed', () => {
  test('are marked as practice once, on a training server only, and never again after', async () => {
    const q = (sql, p) => h.pool.query(sql, p);
    // A live server: only the marker is left, so a later switch to training cannot relabel real incidents.
    h.config.trainingMode = false;
    const real = await report({ lat: -17.80, lng: 31.00 });
    await q(`DELETE FROM app_settings WHERE key = 'practice_flag_backfill'`);
    assert.equal(await mode.markEarlierPractice(h.pool), 0);
    h.config.trainingMode = true;
    assert.equal(await mode.markEarlierPractice(h.pool), 0);
    assert.equal((await q('SELECT is_practice FROM incidents WHERE id = $1', [real.id])).rows[0].is_practice, false);
    // A training server upgraded to this version: what it already holds was made in training.
    await q(`DELETE FROM app_settings WHERE key = 'practice_flag_backfill'`);
    assert.ok(await mode.markEarlierPractice(h.pool) >= 1);
    assert.equal((await q('SELECT is_practice FROM incidents WHERE id = $1', [real.id])).rows[0].is_practice, true);
    assert.equal(await mode.markEarlierPractice(h.pool), 0);
    h.config.trainingMode = false;
  });
});

