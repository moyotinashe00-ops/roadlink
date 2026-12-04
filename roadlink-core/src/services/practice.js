// Practice incidents: sample crashes around Harare for training dispatchers, and a clean-up before going live.
const fs = require('fs/promises');
const config = require('../config');
const { withTransaction } = require('../db');
const { conflict } = require('../middleware/errors');
const { createIncident } = require('./incidentService');
const notify = require('./notifications');

const SCENES = [
  ['Samora Machel Ave and Julius Nyerere Way', -17.8303, 31.0502, 'critical', 3, 'Kombi and car collided, one person trapped'],
  ['Mbare Musika rank', -17.8612, 31.0441, 'serious', 2, 'Pedestrians hit by a reversing truck'],
  ['Borrowdale Road near Sam Levy', -17.7642, 31.0889, 'minor', 1, 'Two cars, minor injuries'],
  ['Seke Road, Chitungwiza turn-off', -17.9504, 31.0712, 'fatal', 2, 'Head-on collision, one person not breathing'],
  ['Simon Mazorodze Road, Southerton', -17.8701, 31.0105, 'serious', 4, 'Bus left the road'],
  ['Enterprise Road, Highlands', -17.8016, 31.0911, 'minor', 1, 'Motorbike fell, rider hurt his arm'],
  ['Airport Road roundabout', -17.9012, 31.0901, 'critical', 1, 'Car rolled, driver unconscious'],
  ['Bulawayo Road, Warren Park', -17.8442, 30.9802, 'serious', 3, 'Rear-end crash, neck injuries'],
];

/**
 * Add `count` sample incidents (at most one per scene). Only in training mode: in live mode they would be real
 * reports and alert real police units. Returns the incidents created, or merged into one already open nearby.
 */
async function loadPracticeIncidents(count = 5, user = null) {
  if (!config.trainingMode) throw conflict('Switch the server to training mode first: practice incidents would alert real units', 'LIVE_MODE');
  const n = Math.max(1, Math.min(SCENES.length, Math.floor(Number(count)) || 5));
  const made = [];
  for (const [label, lat, lng, severity, victims, what] of SCENES.slice(0, n)) {
    const { row, merged } = await createIncident({
      lat, lng, severity, victim_count: victims, description: `Practice: ${what}`,
      source: 'voice', location_accuracy: 'approximate', location_label: label, reporter_phone: '+263 77 000 0000',
    }, user);
    made.push({ id: row.id, reference_number: row.reference_number, severity, location_label: label, merged: Boolean(merged) });
  }
  return made;
}

/**
 * Delete every practice incident, in either mode. Crews, police units and trauma bays they held are freed first.
 * Nothing is sent to anyone (no SMS, no push): the screens are told which incidents went, and drop them.
 */
async function clearPracticeIncidents() {
  const removed = await withTransaction(async (db) => {
    const { rows: incs } = await db.query('SELECT id, status, photo_path FROM incidents WHERE is_practice FOR UPDATE');
    if (!incs.length) return [];
    const open = incs.filter((i) => i.status !== 'closed').map((i) => i.id);
    if (open.length) {
      const { rows: lead } = await db.query(
        `SELECT ambulance_id, police_unit_id, police_state, hospital_id, hospital_state, bay_reserved
         FROM assignments WHERE incident_id = ANY($1::uuid[])`, [open]);
      const { rows: extra } = await db.query(
        `SELECT ambulance_id, hospital_id, hospital_state, bay_reserved
         FROM incident_extra_ambulances WHERE incident_id = ANY($1::uuid[]) AND released_at IS NULL`, [open]);
      const ambulances = [...lead, ...extra].map((r) => r.ambulance_id).filter(Boolean);
      const units = lead.filter((r) => r.police_unit_id && r.police_state !== 'cleared').map((r) => r.police_unit_id);
      if (ambulances.length) await db.query('UPDATE ambulances SET is_available = TRUE WHERE id = ANY($1::uuid[])', [ambulances]);
      if (units.length) await db.query('UPDATE police_units SET is_available = TRUE WHERE id = ANY($1::uuid[])', [units]);
      // A bay held for a practice patient who never arrived goes back on the hospital's free count.
      for (const r of [...lead, ...extra]) {
        if (r.bay_reserved && r.hospital_id && r.hospital_state !== 'admitted') {
          await db.query(
            `UPDATE hospitals SET trauma_bays_free = LEAST(trauma_bays_total, trauma_bays_free + 1), capacity_updated_at = now()
             WHERE id = $1`, [r.hospital_id]);
        }
      }
    }
    await db.query('DELETE FROM incidents WHERE id = ANY($1::uuid[])', [incs.map((i) => i.id)]);
    return incs;
  });
  for (const i of removed) if (i.photo_path) fs.unlink(i.photo_path).catch(() => {});
  if (removed.length) {
    notify.broadcastAll('incidents:removed', { ids: removed.map((i) => i.id), reason: 'practice_cleared' });
    notify.broadcastAll('hospital:capacity', {});
  }
  return removed.length;
}

module.exports = { SCENES, loadPracticeIncidents, clearPracticeIncidents };
