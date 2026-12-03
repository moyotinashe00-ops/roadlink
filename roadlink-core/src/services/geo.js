const config = require('../config');

/** Real roads are longer than the straight line; 1.4 is a common urban detour factor. */
const DETOUR_FACTOR = 1.4;

/**
 * Built-in ETA estimate from straight-line metres: distance x 1.4 detour, at the average speed in ETA_AVG_SPEED_KMH.
 * Used whenever road routing is switched off, slow or unreachable.
 */
function estimateMinutes(meters) {
  if (meters == null) return null;
  const metresPerMinute = (config.etaAvgSpeedKmh * 1000) / 60;
  return Math.max(1, Math.ceil((meters * DETOUR_FACTOR) / metresPerMinute));
}

// ---------------------------------------------------------------------------
// Road routing (optional). Point ROUTING_URL at an OSRM server, e.g. https://router.project-osrm.org for testing or
// your own OSRM with the Zimbabwe extract from Geofabrik for production. OSRM's driving times assume free-flowing
// traffic, so they are multiplied by ROUTING_TRAFFIC_FACTOR. A slow or failed lookup never blocks dispatch: the
// caller gets the straight-line estimate instead, marked source 'estimate'.
// ---------------------------------------------------------------------------
const cache = new Map(); // "lat,lng>lat,lng" (rounded to ~10 m) -> { minutes, at }
const CACHE_MS = 2 * 60 * 1000;
const key = (a, b) => `${a.lat.toFixed(4)},${a.lng.toFixed(4)}>${b.lat.toFixed(4)},${b.lng.toFixed(4)}`;

async function osrm(path) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), config.routingTimeoutMs);
  try {
    const res = await fetch(`${config.routingUrl.replace(/\/$/, '')}${path}`, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`routing HTTP ${res.status}`);
    const body = await res.json();
    if (body.code !== 'Ok') throw new Error(`routing ${body.code}`);
    return body;
  } finally {
    clearTimeout(timer);
  }
}

const toMinutes = (seconds) => Math.max(1, Math.ceil((seconds * config.routingTrafficFactor) / 60));
const valid = (p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lng);

/**
 * Driving minutes from `from` to `to` ({lat, lng}). `meters` is the straight-line distance, used for the fallback.
 * Returns { minutes, source: 'road' | 'estimate' }.
 */
async function routeMinutes(from, to, meters) {
  const fallback = { minutes: estimateMinutes(meters), source: 'estimate' };
  if (!config.routingUrl || !valid(from) || !valid(to)) return fallback;
  const k = key(from, to);
  const hit = cache.get(k);
  if (hit && Date.now() - hit.at < CACHE_MS) return { minutes: hit.minutes, source: 'road' };
  try {
    const body = await osrm(`/route/v1/driving/${from.lng},${from.lat};${to.lng},${to.lat}?overview=false`);
    const minutes = toMinutes(body.routes[0].duration);
    cache.set(k, { minutes, at: Date.now() });
    return { minutes, source: 'road' };
  } catch (err) {
    if (config.env !== 'test') console.warn(`[routing] falling back to the estimate: ${err.message}`);
    return fallback;
  }
}

/**
 * Driving minutes from each of several origins to one destination, in a single request (OSRM table service).
 * `origins` is [{lat, lng, meters}]. Returns [{ minutes, source }] in the same order.
 */
async function routeMinutesMany(origins, to) {
  const fallback = origins.map((o) => ({ minutes: estimateMinutes(o.meters), source: 'estimate' }));
  if (!config.routingUrl || !origins.length || !valid(to) || !origins.every(valid)) return fallback;
  try {
    const coords = [...origins, to].map((p) => `${p.lng},${p.lat}`).join(';');
    const sources = origins.map((_, i) => i).join(';');
    const body = await osrm(`/table/v1/driving/${coords}?sources=${sources}&destinations=${origins.length}&annotations=duration`);
    return origins.map((o, i) => {
      const s = body.durations[i] && body.durations[i][0];
      return s == null ? fallback[i] : { minutes: toMinutes(s), source: 'road' };
    });
  } catch (err) {
    if (config.env !== 'test') console.warn(`[routing] falling back to the estimate: ${err.message}`);
    return fallback;
  }
}

function insideZimbabwe(lat, lng) {
  const b = config.zwBounds;
  return lat >= b.minLat && lat <= b.maxLat && lng >= b.minLng && lng <= b.maxLng;
}

module.exports = { estimateMinutes, routeMinutes, routeMinutesMany, insideZimbabwe, _routeCache: cache };
