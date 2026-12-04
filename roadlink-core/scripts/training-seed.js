// Usage: node scripts/training-seed.js [count]
// Fills a server in TRAINING mode with sample practice incidents around Harare so new dispatchers can train. Refuses
// in live mode, because those incidents would alert real police units. An administrator can do the same from the
// dispatch console (Admin > Server mode), which is usually easier.
const { pool } = require('../src/db');
const mode = require('../src/services/mode');
const { loadPracticeIncidents } = require('../src/services/practice');

(async () => {
  try {
    if (await mode.load() !== 'training') {
      console.error('[training] Refusing: the server is in live mode. Switch it to training first (Admin > Server mode).');
      process.exitCode = 1;
      return;
    }
    for (const i of await loadPracticeIncidents(Number(process.argv[2]) || 5)) {
      console.log(`[training] ${i.reference_number} ${i.severity} at ${i.location_label}${i.merged ? ' (merged)' : ''}`);
    }
  } catch (err) {
    console.error('[training] failed:', err.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
})();
