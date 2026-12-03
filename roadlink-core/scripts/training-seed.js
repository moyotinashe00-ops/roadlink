// Usage: TRAINING_MODE=true node scripts/training-seed.js [count]
// Fills a PRACTICE server with sample incidents around Harare so new dispatchers can train. Refuses to run unless
// TRAINING_MODE is on, because those incidents would otherwise alert real police units.
const config = require('../src/config');
const { pool } = require('../src/db');
const { createIncident } = require('../src/services/incidentService');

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

(async () => {
  if (!config.trainingMode) {
    console.error('[training] Refusing: set TRAINING_MODE=true. This script is for a practice server only.');
    process.exitCode = 1;
    return;
  }
  const count = Math.max(1, Math.min(SCENES.length, Number(process.argv[2]) || 5));
  try {
    for (const [label, lat, lng, severity, victims, what] of SCENES.slice(0, count)) {
      const { row } = await createIncident({
        lat, lng, severity, victim_count: victims, description: `Practice: ${what}`,
        source: 'voice', location_accuracy: 'approximate', location_label: label, reporter_phone: '+263 77 000 0000',
      });
      console.log(`[training] ${row.reference_number} ${severity} at ${label}`);
    }
  } catch (err) {
    console.error('[training] failed:', err.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
})();
