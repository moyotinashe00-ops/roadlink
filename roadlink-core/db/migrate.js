// Usage: node db/migrate.js [--seed]
//
// Applies the schema (safe to run on every start). Then, on a server:
//  --seed      adds the demo hospitals, units and accounts. Refused in production unless the server is a training
//              server (TRAINING_MODE=true) with its own SEED_PASSWORD, so a live server never carries known logins.
//  ADMIN_EMAIL and ADMIN_PASSWORD, when both are set, create the first administrator if the system has none.
//              That account then adds everyone else from the admin screens. Leave them unset afterwards.
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const { pool } = require('../src/db');
const config = require('../src/config');
const { seed } = require('./seed');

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
    if (process.argv.includes('--seed')) {
      if (config.env === 'production' && !config.trainingMode) {
        throw new Error('Refusing to seed demo accounts in production. Set TRAINING_MODE=true for a practice server.');
      }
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
