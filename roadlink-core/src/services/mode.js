// Training or live, switched by an administrator while the server runs.
//
// The current mode lives in `config.trainingMode`, which every check already reads: the training banner (/health,
// /api/v1/status), push alerts and SMS (never sent in training) and new incidents (tagged as practice). This module
// keeps that value in step with the database, so it survives restarts and reaches every running copy of the API.
const config = require('../config');
const { query } = require('../db');

const KEY = 'mode';
let timer = null;

const current = () => (config.trainingMode ? 'training' : 'live');

/** Read the saved mode, if an administrator has ever set one; otherwise keep TRAINING_MODE's value. */
async function load(db = { query }) {
  const { rows } = await db.query('SELECT value FROM app_settings WHERE key = $1', [KEY]);
  if (rows[0]) config.trainingMode = rows[0].value === 'training';
  return current();
}

/** Save a new mode and tell every connected screen. Returns { mode, changed }. */
async function set(mode, user) {
  if (!['training', 'live'].includes(mode)) throw new Error(`unknown mode ${mode}`);
  const before = current();
  await query(
    `INSERT INTO app_settings (key, value, updated_by) VALUES ($1, $2, $3)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [KEY, mode, user ? user.id : null]);
  config.trainingMode = mode === 'training';
  // Loaded lazily: notifications requires views and the database, and this module is also used by db/migrate.js.
  require('./notifications').broadcastAll('mode', { mode, training: config.trainingMode });
  if (before !== mode) console.log(`[mode] ${before} -> ${mode}${user ? ` by ${user.email || user.id}` : ''}`);
  return { mode, changed: before !== mode };
}

/** Who changed it last, and when. */
async function details() {
  const { rows } = await query(
    `SELECT s.updated_at, u.name AS updated_by FROM app_settings s LEFT JOIN users u ON u.id = s.updated_by WHERE s.key = $1`, [KEY]);
  return { mode: current(), changed_at: rows[0] ? rows[0].updated_at : null, changed_by: rows[0] ? rows[0].updated_by : null };
}

/** Pick up a change made through another running copy of the API (checks every 30 s). */
function startRefresh(ms = 30000) {
  stopRefresh();
  timer = setInterval(() => {
    const before = current();
    load().then((after) => {
      if (after !== before) require('./notifications').broadcastAll('mode', { mode: after, training: config.trainingMode });
    }).catch((err) => console.error('[mode] refresh failed:', err.message));
  }, ms);
  timer.unref();
}
function stopRefresh() { if (timer) clearInterval(timer); timer = null; }

/**
 * Incidents saved before the switch existed carry no practice flag. Runs once per database (it leaves a marker in
 * app_settings): if the server was a training server at that moment, every existing incident was made in training,
 * so they are all marked as practice. On a live server it only leaves the marker, so a later switch to training can
 * never turn real incidents into practice ones. Returns how many incidents it marked.
 */
async function markEarlierPractice(db = { query }) {
  const { rowCount } = await db.query(
    `INSERT INTO app_settings (key, value) VALUES ('practice_flag_backfill', $1) ON CONFLICT (key) DO NOTHING`, [current()]);
  if (!rowCount || !config.trainingMode) return 0;
  const r = await db.query('UPDATE incidents SET is_practice = TRUE WHERE NOT is_practice');
  return r.rowCount;
}

module.exports = { load, set, details, current, startRefresh, stopRefresh, markEarlierPractice };
