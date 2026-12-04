// Usage: node db/migrate.js [--seed]
//
// Applies the schema (safe to run on every start). Then, on a server:
//  --seed      adds the demo hospitals, units and accounts, but only while the server is in training mode (the mode an
//              administrator last chose, or TRAINING_MODE before anyone has), and in production only with its own
//              SEED_PASSWORD. On a live server it is skipped, so a start command that always passes --seed is safe.
//  ADMIN_EMAIL and ADMIN_PASSWORD, when both are set, create the first administrator if the system has none.
//              That account then adds everyone else from the admin screens. Leave them unset afterwards.
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const { pool } = require('../src/db');
const config = require('../src/config');
const { seed } = require('./seed');
const mode = require('../src/services/mode');

async function ensureFirstAdmin() {
  const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || '';
  if (!email || !password) return;
  const { rows } = await pool.query("SELECT 1 FROM users WHERE role = 'admin' AND is_active LIMIT 1");
  if (rows.length) {
    console.log('[migrate] an administrator already exists; ADMIN_EMAIL and ADMIN_PASSWORD can be removed');
    return;
  }
  if (password.length < 12) throw new Error('ADMIN_PASSWORD must be at least 12 characters.');
  await pool.query(
    `INSERT INTO users (name, email, password_hash, role) VALUES ('Administrator', $1, $2, 'admin')
     ON CONFLICT (email) DO UPDATE SET role = 'admin', is_active = TRUE, password_hash = EXCLUDED.password_hash`,
    [email, await bcrypt.hash(password, 10)]);
  console.log(`[migrate] first administrator created: ${email}`);
}

(async () => {
  try {
    const sql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
    await pool.query(sql);
    console.log('[migrate] schema applied');
    const current = await mode.load(pool);
    const marked = await mode.markEarlierPractice(pool);
    if (marked) console.log(`[migrate] ${marked} incidents made before the mode switch existed marked as practice`);
    if (process.argv.includes('--seed') && config.env === 'production' && current === 'live') {
      console.log('[migrate] live mode: demo data not loaded');
    } else if (process.argv.includes('--seed')) {
      if (config.env === 'production' && !process.env.SEED_PASSWORD) {
        throw new Error('Set SEED_PASSWORD before seeding a hosted training server; the default password is public.');
      }
      await seed(pool, config.seedPassword);
      console.log('[migrate] demo data seeded (demo accounts use SEED_PASSWORD)');
    }
    await ensureFirstAdmin();
  } catch (err) {
    console.error('[migrate] failed:', err.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
})();
