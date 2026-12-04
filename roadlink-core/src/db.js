const { Pool } = require('pg');
const config = require('./config');

// Give up on a connection after 10 s instead of waiting forever, so a start against a database that is down (or
// still moving between hosts) fails and the platform restarts it, rather than hanging with no error.
const pool = new Pool({ connectionString: config.databaseUrl, max: 10, connectionTimeoutMillis: 10000 });

pool.on('error', (err) => {
  console.error('[db] idle client error', err.message);
});

const query = (text, params) => pool.query(text, params);

/** Run `fn(client)` inside a transaction; rolls back on throw. */
async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { pool, query, withTransaction };
