// Analytics for the dispatch desk and administrators: measured response times, how good the ETAs were, and where
// accidents keep happening. Everything is computed from the audit trail (status_updates), so the figures are what
// really happened, not what the system planned.
const express = require('express');
const { sameKind } = require('../services/practice-filter');
const { z } = require('zod');
const { query } = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const { validate } = require('../middleware/validate');

const router = express.Router();
router.use(authenticate, requireRole('dispatcher', 'admin'));

const period = z.object({
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});
const range = (q) => [q.from || new Date(Date.now() - 30 * 86400000), q.to || new Date(Date.now() + 86400000)];

// One row per incident with the moment each stage was first reached. Shared by the summary and the CSV export.
// A function, not a constant: which kind of incident it counts follows the current mode.
const stagesSql = () => `
  SELECT i.id, i.reference_number, i.severity, i.reported_severity, i.severity_confirmed, i.source, i.status,
         i.victim_count, i.created_at, i.closed_at, a.ambulance_eta_minutes, a.ambulance_eta_source, a.ambulance_assigned_at,
         (SELECT substr(su.event, 17) FROM status_updates su WHERE su.incident_id = i.id AND su.event LIKE 'incident\\_closed\\_%'
           ORDER BY su.id DESC LIMIT 1) AS outcome,
         MIN(su.created_at) FILTER (WHERE su.event = 'police_accepted')                                  AS police_accepted,
         MIN(su.created_at) FILTER (WHERE su.event = 'police_on_scene')                                  AS police_on_scene,
         MIN(su.created_at) FILTER (WHERE su.event IN ('ambulance_assigned', 'ambulance_reassigned'))    AS amb_assigned,
         MIN(su.created_at) FILTER (WHERE su.event = 'ambulance_on_scene')                               AS amb_on_scene,
         MIN(su.created_at) FILTER (WHERE su.event = 'ambulance_on_scene' AND su.created_at >= a.ambulance_assigned_at) AS lead_on_scene,
         MIN(su.created_at) FILTER (WHERE su.event = 'patient_admitted')                                 AS admitted
  FROM incidents i
  LEFT JOIN assignments a ON a.incident_id = i.id
  LEFT JOIN status_updates su ON su.incident_id = i.id
  WHERE i.created_at >= $1 AND i.created_at < $2 AND ${sameKind('i')}
  GROUP BY i.id, a.ambulance_eta_minutes, a.ambulance_eta_source, a.ambulance_assigned_at`;

const secs = (a, b) => `extract(epoch FROM (${b} - ${a}))`;
const INTERVALS = {
  report_to_police_accepted: secs('created_at', 'police_accepted'),
  report_to_police_on_scene: secs('created_at', 'police_on_scene'),
  report_to_ambulance_assigned: secs('created_at', 'amb_assigned'),
  ambulance_assigned_to_on_scene: secs('amb_assigned', 'amb_on_scene'),
  report_to_ambulance_on_scene: secs('created_at', 'amb_on_scene'),
  report_to_hospital_admission: secs('created_at', 'admitted'),
};

/**
 * GET /analytics/response-times?from&to
 * For each interval: how many incidents reached it, and the average, median and 90th percentile in seconds.
 * The 90th percentile matters most for emergencies: it is the wait the unluckiest one in ten people had.
 */
router.get('/response-times', validate(period, 'query'), async (req, res) => {
  const [from, to] = range(req.valid.query);
  const cols = Object.entries(INTERVALS).map(([k, e]) => `
    count(${e})::int AS ${k}_n,
    round(avg(${e}))::int AS ${k}_avg_s,
    round(percentile_cont(0.5) WITHIN GROUP (ORDER BY ${e}))::int AS ${k}_p50_s,
    round(percentile_cont(0.9) WITHIN GROUP (ORDER BY ${e}))::int AS ${k}_p90_s`).join(',');
  const etaErr = `(extract(epoch FROM (lead_on_scene - ambulance_assigned_at)) / 60.0 - ambulance_eta_minutes)`;
  const { rows: [r] } = await query(
    `WITH t AS (${stagesSql()})
     SELECT count(*)::int AS total_incidents,
            count(*) FILTER (WHERE status = 'closed')::int AS closed_incidents,
            count(*) FILTER (WHERE severity_confirmed AND severity <> reported_severity)::int AS severity_corrected,
            ${cols},
            count(${etaErr})::int AS eta_n,
            round(avg(${etaErr})::numeric, 1)::float AS eta_mean_error_min,
            round(avg(abs(${etaErr}))::numeric, 1)::float AS eta_mean_abs_error_min,
            round(100.0 * count(*) FILTER (WHERE abs(${etaErr}) <= 3) / NULLIF(count(${etaErr}), 0))::int AS eta_within_3_min_pct
     FROM t`, [from, to]);

  const intervals = Object.keys(INTERVALS).map((k) => ({
    key: k, n: r[`${k}_n`], avg_s: r[`${k}_avg_s`], p50_s: r[`${k}_p50_s`], p90_s: r[`${k}_p90_s`],
  }));
  const { rows: bySeverity } = await query(
    `WITH t AS (${stagesSql()})
     SELECT severity, count(*)::int AS count,
            round(percentile_cont(0.5) WITHIN GROUP (ORDER BY ${INTERVALS.report_to_ambulance_on_scene}))::int AS report_to_ambulance_on_scene_p50_s
     FROM t GROUP BY severity ORDER BY array_position(ARRAY['fatal','critical','serious','minor'], severity)`, [from, to]);

  res.json({
    period: { from, to },
    total_incidents: r.total_incidents,
    closed_incidents: r.closed_incidents,
    severity_corrected: r.severity_corrected,
    intervals,
    eta_accuracy: {
      n: r.eta_n,
      // Positive: crews arrived later than the ETA said.
      mean_error_min: r.eta_mean_error_min,
      mean_abs_error_min: r.eta_mean_abs_error_min,
      within_3_min_pct: r.eta_within_3_min_pct,
    },
    by_severity: bySeverity,
  });
});

/** GET /analytics/handover — open incidents and every follow-up still to do, for the next shift. */
router.get('/handover', async (req, res) => res.json(await require('../services/incidentService').handover(req.user)));

/** GET /analytics/incidents.csv?from&to — one line per incident with every stage time, for a spreadsheet. */
router.get('/incidents.csv', validate(period, 'query'), async (req, res) => {
  const [from, to] = range(req.valid.query);
  const { rows } = await query(`${stagesSql()} ORDER BY i.created_at`, [from, to]);
  const cols = ['reference_number', 'created_at', 'source', 'reported_severity', 'severity', 'severity_confirmed', 'victim_count',
    'status', 'outcome', 'police_accepted', 'police_on_scene', 'amb_assigned', 'amb_on_scene', 'admitted', 'closed_at',
    'ambulance_eta_minutes', 'ambulance_eta_source'];
  const cell = (v) => {
    if (v == null) return '';
    const s = v instanceof Date ? v.toISOString() : String(v);
    // Quote, and stop a spreadsheet treating a value as a formula.
    return /^[=+\-@]/.test(s) || /[",\n]/.test(s) ? `"${s.replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"` : s;
  };
  const csv = [cols.join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\n');
  res.type('text/csv').attachment(`roadlink-incidents-${from.toISOString().slice(0, 10)}.csv`).send(`${csv}\n`);
});

/**
 * GET /analytics/hotspots?days=90&radius_m=250&min_count=2
 * Groups incidents that happened within `radius_m` of each other and returns each group's centre, how many incidents
 * it holds, how bad they were, and the most recent one. Black spots for police and the roads authority.
 */
router.get('/hotspots',
  validate(z.object({
    days: z.coerce.number().int().min(1).max(3650).default(90),
    radius_m: z.coerce.number().int().min(50).max(5000).default(250),
    min_count: z.coerce.number().int().min(1).max(100).default(2),
  }), 'query'),
  async (req, res) => {
    const { days, radius_m: radius, min_count: minCount } = req.valid.query;
    // Web Mercator stretches distances by 1/cos(latitude); scale the radius so it is right on the ground.
    const { rows } = await query(
      `WITH pts AS (
         SELECT id, severity, created_at, location,
                ST_ClusterDBSCAN(ST_Transform(location::geometry, 3857), eps => $2 / cos(radians(ST_Y(location::geometry))), minpoints => 1)
                  OVER () AS cid
         FROM incidents
         -- False alarms are not accidents, so they never make a spot look dangerous.
         WHERE created_at > now() - make_interval(days => $1::int) AND ${sameKind()}
           AND NOT EXISTS (SELECT 1 FROM status_updates su
                           WHERE su.incident_id = incidents.id AND su.event = 'incident_closed_false_alarm'))
       SELECT ST_Y(ST_Centroid(ST_Collect(location::geometry))) AS lat,
              ST_X(ST_Centroid(ST_Collect(location::geometry))) AS lng,
              count(*)::int AS count,
              count(*) FILTER (WHERE severity = 'fatal')::int AS fatal,
              count(*) FILTER (WHERE severity = 'critical')::int AS critical,
              count(*) FILTER (WHERE severity = 'serious')::int AS serious,
              count(*) FILTER (WHERE severity = 'minor')::int AS minor,
              max(created_at) AS last_at,
              -- A simple weight for colouring the map: a death counts as much as five minor bumps.
              sum(CASE severity WHEN 'fatal' THEN 5 WHEN 'critical' THEN 3 WHEN 'serious' THEN 2 ELSE 1 END)::int AS score
       FROM pts GROUP BY cid HAVING count(*) >= $3
       ORDER BY score DESC, count DESC LIMIT 100`, [days, radius, minCount]);
    res.json({ days, radius_m: radius, hotspots: rows.map((r) => ({ ...r, last_at: new Date(r.last_at).toISOString() })) });
  });

module.exports = router;
