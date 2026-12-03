// Rate limiting with counters kept in PostgreSQL.
//
// express-rate-limit keeps its counters in the server's memory by default, so they reset on every restart and each
// server process counts on its own (two processes = double the limit). PostgresStore keeps them in the
// `rate_limit_hits` table instead: one row per client per limiter, counted with a single atomic upsert. The table is
// UNLOGGED (fast, and losing counters in a database crash is harmless). Set RATE_LIMIT_STORE=memory to go back to
// in-memory counters, e.g. if the database is the bottleneck.
//
// If the database cannot be reached the limiter lets the request through (passOnStoreError): a reporting outage
// must never be caused by the rate limiter.
const rateLimit = require('express-rate-limit');
const config = require('../config');
const { query } = require('../db');

class PostgresStore {
  constructor(prefix) {
    this.prefix = `${prefix}:`;
    this.localKeys = false;
  }

  init(options) {
    this.windowMs = options.windowMs;
  }

  async get(key) {
    const { rows } = await query('SELECT hits, reset_at FROM rate_limit_hits WHERE key = $1 AND reset_at > now()', [this.prefix + key]);
    return rows[0] ? { totalHits: rows[0].hits, resetTime: rows[0].reset_at } : undefined;
  }

  async increment(key) {
    // A counter whose window has ended starts again at 1 with a fresh window.
    const { rows } = await query(
      `INSERT INTO rate_limit_hits (key, hits, reset_at) VALUES ($1, 1, now() + make_interval(secs => $2::double precision))
       ON CONFLICT (key) DO UPDATE SET
         hits     = CASE WHEN rate_limit_hits.reset_at <= now() THEN 1 ELSE rate_limit_hits.hits + 1 END,
         reset_at = CASE WHEN rate_limit_hits.reset_at <= now() THEN EXCLUDED.reset_at ELSE rate_limit_hits.reset_at END
       RETURNING hits, reset_at`, [this.prefix + key, this.windowMs / 1000]);
    return { totalHits: rows[0].hits, resetTime: rows[0].reset_at };
  }

  async decrement(key) {
    await query('UPDATE rate_limit_hits SET hits = GREATEST(0, hits - 1) WHERE key = $1', [this.prefix + key]);
  }

  async resetKey(key) {
    await query('DELETE FROM rate_limit_hits WHERE key = $1', [this.prefix + key]);
  }

  async resetAll() {
    await query('DELETE FROM rate_limit_hits WHERE key LIKE $1', [`${this.prefix}%`]);
  }
}

/** Remove counters whose window ended long ago. Called by the background sweeper. */
async function pruneRateLimits() {
  if (config.rateLimitStore !== 'postgres') return 0;
  const { rowCount } = await query("DELETE FROM rate_limit_hits WHERE reset_at < now() - interval '1 hour'");
  return rowCount;
}

/**
 * Build a limiter. `name` keeps each limiter's counters apart. Options are express-rate-limit's; standard headers,
 * no legacy headers and fail-open are the defaults.
 */
function limiter(name, options) {
  return rateLimit({
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    passOnStoreError: true,
    ...(config.rateLimitStore === 'postgres' ? { store: new PostgresStore(name) } : {}),
    ...options,
  });
}

module.exports = { limiter, PostgresStore, pruneRateLimits };
