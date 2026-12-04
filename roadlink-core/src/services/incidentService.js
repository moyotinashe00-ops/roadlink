const config = require('../config');
const { pool, query, withTransaction } = require('../db');
const { forbidden, notFound, conflict } = require('../middleware/errors');
const { AMBULANCE_ORDER_SQL, nearestPoliceUnit, recommendHospitals } = require('./dispatchService');
const { routeMinutes } = require('./geo');
const notify = require('./notifications');
const { publicView, staffView, extraAmbulances, VITALS_AUDIENCES } = require('./views');
const { sendSms } = require('./sms');

// Order matters: the headline status only ever moves FORWARD. Police, ambulance and hospital
// progress in parallel, so e.g. "ambulanceAssigned" can arrive before "policeOnScene"; the
// later-but-lower event is still written to the audit trail but never regresses the status
// a citizen sees. These strings are the exact values the Flutter IncidentStatus enum parses.
const STATUS_ORDER = [
  'reported', 'policeNotified', 'policeOnScene', 'ambulanceAssigned', 'ambulanceEnRoute',
  'ambulanceOnScene', 'transporting', 'hospitalNotified', 'admitted', 'closed',
];
const SEVERITY_ORDER = ['minor', 'serious', 'critical', 'fatal'];
const AMBULANCE_STATES = ['assigned', 'enRoute', 'onScene', 'transporting', 'arrived'];
// Once the crew is at the scene or has a patient on board, reassigning would strand them.
const AMBULANCE_COMMITTED_STATES = ['onScene', 'transporting', 'arrived'];
// Held while a new incident is created so simultaneous reports of one crash are merged, not duplicated.
const CREATE_INCIDENT_LOCK = 727001;
// The lead crew plus this many more. A bus crash may need several; beyond this a major-incident plan applies.
const MAX_EXTRA_AMBULANCES = Math.max(0, Math.round(config.maxExtraAmbulances));
const rank = (list, v) => list.indexOf(v);

const INCIDENT_SELECT = `
  SELECT i.id, i.reference_number,
         ST_Y(i.location::geometry) AS lat, ST_X(i.location::geometry) AS lng,
         i.location_accuracy, i.location_label, i.severity, i.victim_count, i.verified_victim_count,
         i.description, i.hazard_notes, (i.photo_path IS NOT NULL) AS has_photo,
         i.status, i.source, i.reporter_phone, i.report_count, i.created_at, i.updated_at, i.closed_at, i.is_practice,
         a.police_unit_id, a.police_state, a.ambulance_id, a.ambulance_state, a.ambulance_eta_minutes,
         a.hospital_id, a.hospital_state, a.hospital_eta_minutes,
         a.hospital_assigned_at, a.ambulance_assigned_at, a.ambulance_eta_source, a.hospital_eta_source,
         a.bay_reserved, a.hospital_note,
         pu.name AS police_unit_name, amb.plate_number AS ambulance_plate, h.name AS hospital_name,
         h.contact_number AS hospital_phone,
         ST_Y(h.location::geometry) AS hospital_lat, ST_X(h.location::geometry) AS hospital_lng,
         cr.reference_number AS case_reference,
         i.reported_severity, i.severity_confirmed, i.ambulance_alert_at,
         (SELECT COALESCE(json_agg(json_build_object('ambulance_id', x.ambulance_id, 'plate_number', xa.plate_number,
                  'state', x.state, 'eta_minutes', x.eta_minutes, 'eta_source', x.eta_source, 'assigned_at', x.assigned_at,
                  'hospital_id', x.hospital_id, 'hospital_name', xh.name, 'hospital_state', x.hospital_state,
                  'hospital_eta_minutes', x.hospital_eta_minutes, 'hospital_assigned_at', x.hospital_assigned_at,
                  'hospital_phone', xh.contact_number, 'hospital_lat', ST_Y(xh.location::geometry), 'hospital_lng', ST_X(xh.location::geometry),
                  'bay_reserved', x.bay_reserved, 'hospital_note', x.hospital_note)
                  ORDER BY x.id), '[]'::json)
            FROM incident_extra_ambulances x JOIN ambulances xa ON xa.id = x.ambulance_id LEFT JOIN hospitals xh ON xh.id = x.hospital_id
           WHERE x.incident_id = i.id AND x.released_at IS NULL) AS extra_ambulances,
         (SELECT count(*)::int FROM incident_notes n WHERE n.incident_id = i.id AND n.follow_up AND n.done_at IS NULL) AS open_followups,
         (SELECT substr(su.event, 17) FROM status_updates su
           WHERE su.incident_id = i.id AND su.event LIKE 'incident\\_closed\\_%' ORDER BY su.id DESC LIMIT 1) AS close_outcome,
         -- The stages an incident has really passed through, in the order they happened. Built from the timeline's
         -- events, NOT from the single headline status: that only ever moves forward by rank, so once the hospital is
         -- notified it can no longer show the crew's later steps. Ordered by id because rows written in one
         -- transaction share a timestamp.
         (SELECT COALESCE(json_agg(json_build_object('status', m.s, 'at', m.t) ORDER BY m.first_id), '[]'::json)
            FROM (SELECT stage AS s, MIN(id) AS first_id, MIN(created_at) AS t
                    FROM (SELECT id, created_at, CASE
                            WHEN event = 'incident_created' THEN 'reported'
                            WHEN event = 'police_notified' THEN 'policeNotified'
                            WHEN event = 'police_on_scene' THEN 'policeOnScene'
                            WHEN event IN ('ambulance_assigned', 'ambulance_reassigned') THEN 'ambulanceAssigned'
                            WHEN event = 'ambulance_en_route' THEN 'ambulanceEnRoute'
                            WHEN event = 'ambulance_on_scene' THEN 'ambulanceOnScene'
                            WHEN event = 'ambulance_transporting' THEN 'transporting'
                            WHEN event = 'hospital_notified' THEN 'hospitalNotified'
                            WHEN event = 'patient_admitted' THEN 'admitted'
                            WHEN event LIKE 'incident\\_closed\\_%' THEN 'closed'
                          END AS stage
                          FROM status_updates WHERE incident_id = i.id) e
                   WHERE stage IS NOT NULL GROUP BY stage) m) AS milestones,
         lv.pulse_bpm AS vit_pulse_bpm, lv.systolic_bp AS vit_systolic_bp, lv.diastolic_bp AS vit_diastolic_bp,
         lv.spo2_percent AS vit_spo2_percent, lv.consciousness AS vit_consciousness, lv.recorded_at AS vit_recorded_at
  FROM incidents i
  LEFT JOIN assignments a      ON a.incident_id = i.id
  LEFT JOIN police_units pu    ON pu.id = a.police_unit_id
  LEFT JOIN ambulances amb     ON amb.id = a.ambulance_id
  LEFT JOIN hospitals h        ON h.id = a.hospital_id
  LEFT JOIN case_references cr ON cr.incident_id = i.id
  LEFT JOIN LATERAL (
    SELECT pulse_bpm, systolic_bp, diastolic_bp, spo2_percent, consciousness, recorded_at
    FROM patient_vitals pv WHERE pv.incident_id = i.id
    ORDER BY pv.recorded_at DESC, pv.id DESC LIMIT 1) lv ON TRUE`;

async function getIncidentRow(db, id) {
  const { rows } = await db.query(`${INCIDENT_SELECT} WHERE i.id = $1`, [id]);
  return rows[0] || null;
}

const actorOf = (user, fallbackRole = 'citizen') => ({
  actor_user_id: user ? user.id : null,
  actor_role: user ? user.role : fallbackRole,
});

async function logEvent(db, incidentId, { actor, event, oldStatus, newStatus, note }) {
  await db.query(
    `INSERT INTO status_updates (incident_id, actor_user_id, actor_role, event, old_status, new_status, note)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [incidentId, actor.actor_user_id, actor.actor_role, event, oldStatus, newStatus, note || null]);
}

/** Move the headline status forward (never backward), and write the audit-trail row. Pass newStatus=null to log only. */
async function setStatus(db, incidentId, newStatus, { actor, event, note }) {
  const { rows } = await db.query('SELECT status FROM incidents WHERE id = $1 FOR UPDATE', [incidentId]);
  const old = rows[0].status;
  const next = newStatus && rank(STATUS_ORDER, newStatus) > rank(STATUS_ORDER, old) ? newStatus : old;
  await db.query('UPDATE incidents SET status = $2, updated_at = now() WHERE id = $1', [incidentId, next]);
  await logEvent(db, incidentId, { actor, event, oldStatus: old, newStatus: next, note });
  return next;
}

async function lockIncident(db, id, { allowClosed = false } = {}) {
  const { rows } = await db.query('SELECT id, status FROM incidents WHERE id = $1 FOR UPDATE', [id]);
  if (!rows[0]) throw notFound('Incident not found');
  if (rows[0].status === 'closed' && !allowClosed) throw conflict('This incident is closed', 'INCIDENT_CLOSED');
  return rows[0];
}

async function getAssignment(db, incidentId) {
  const { rows } = await db.query('SELECT * FROM assignments WHERE incident_id = $1 FOR UPDATE', [incidentId]);
  return rows[0] || null;
}

/**
 * Run a state change: lock the incident, apply `handler` in one transaction, then — only after the
 * commit — fan the result out over WebSockets and push. Notifications therefore never describe a
 * change that was rolled back.
 * handler(db) returns { event, extra?, after?(row) }.
 */
async function mutate(id, handler, { allowClosed = false } = {}) {
  const outcome = await withTransaction(async (db) => {
    await lockIncident(db, id, { allowClosed });
    return handler(db);
  });
  const row = await getIncidentRow(pool, id);
  notify.fanout(row, outcome.event);
  if (outcome.after) await outcome.after(row);
  return { row, ...(outcome.extra || {}) };
}

const pushText = (row) => `${row.severity.toUpperCase()} — ${row.victim_count} victim(s) — ${row.reference_number}`;

// ---------------------------------------------------------------------------
// Creation (citizen app, USSD, or a dispatcher entering a phoned-in report)
// ---------------------------------------------------------------------------
async function createIncident(input, user = null) {
  const { lat, lng } = input;
  const point = 'ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography';

  const created = await withTransaction(async (db) => {
    // Creation is rare and fast, so serialise it. Without this, two reports arriving together both see
    // "no open incident nearby" and each creates one, which alerts two police units for one crash.
    await db.query('SELECT pg_advisory_xact_lock($1)', [CREATE_INCIDENT_LOCK]);

    // Several bystanders usually report the same crash. Merge rather than dispatching twice.
    const dup = await db.query(
      `SELECT id, severity, reported_severity, severity_confirmed, verified_victim_count, victim_count, description FROM incidents
       WHERE status NOT IN ('admitted', 'closed')
         AND updated_at > now() - make_interval(mins => $3::int)   -- last activity, so a long-running scene keeps merging
         AND ST_DWithin(location, ${point}, $4)
         AND is_practice = $5   -- a real report never merges into a practice incident, nor the reverse
       ORDER BY ST_Distance(location, ${point})
       LIMIT 1 FOR UPDATE`,
      [lng, lat, Math.round(config.duplicateWindowMin), config.duplicateRadiusM, config.trainingMode]);

    if (dup.rows[0]) {
      const d = dup.rows[0];
      const worse = (a, b) => (rank(SEVERITY_ORDER, a) > rank(SEVERITY_ORDER, b) ? a : b);
      // What the citizens said always accumulates (worst wins), but a severity or victim count that a police
      // officer has verified at the scene is never overridden by a later bystander report.
      const reported = worse(input.severity, d.reported_severity || d.severity);
      const severity = d.severity_confirmed ? d.severity : worse(input.severity, d.severity);
      const extra = input.description && !d.description.includes(input.description) ? input.description : null;
      const description = extra ? `${d.description} | ${extra}`.replace(/^ \| /, '').slice(0, 500) : d.description;
      await db.query(
        `UPDATE incidents SET report_count = report_count + 1, severity = $2, reported_severity = $5,
                victim_count = CASE WHEN verified_victim_count IS NOT NULL THEN victim_count ELSE GREATEST(victim_count, $3) END,
                description = $4, updated_at = now()
         WHERE id = $1`, [d.id, severity, input.victim_count, description, reported]);
      await setStatus(db, d.id, null, {
        actor: actorOf(user, input.source === 'ussd' ? 'ussd' : 'citizen'),
        event: 'duplicate_report_merged',
        note: `Additional ${input.source} report merged (within ${config.duplicateRadiusM} m)`,
      });
      return { id: d.id, merged: true };
    }

    const ins = await db.query(
      `INSERT INTO incidents (location, location_accuracy, location_label, severity, reported_severity, victim_count,
                              description, source, reporter_phone, created_by, is_practice)
       VALUES (${point}, $3, $4, $5, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
      [lng, lat, input.location_accuracy, input.location_label || null, input.severity, input.victim_count,
        input.description || '', input.source, input.reporter_phone || null, user ? user.id : null,
        config.trainingMode]); // made in training mode = a practice incident
    const id = ins.rows[0].id;
    const actor = actorOf(user, input.source === 'ussd' ? 'ussd' : 'citizen');
    await logEvent(db, id, { actor, event: 'incident_created', oldStatus: null, newStatus: 'reported', note: `Source: ${input.source}` });

    // Alert the nearest police unit immediately, in parallel with dispatch seeing the incident.
    const unit = await nearestPoliceUnit(db, id);
    if (unit) {
      await db.query(
        `INSERT INTO assignments (incident_id, police_unit_id, police_state, police_assigned_at)
         VALUES ($1, $2, 'notified', now())`, [id, unit.id]);
      await setStatus(db, id, 'policeNotified', {
        actor: { actor_user_id: null, actor_role: 'system' },
        event: 'police_notified',
        note: `${unit.name}${unit.is_available ? '' : ' (no unit was marked available; nearest busy unit alerted)'}`,
      });
    }
    return { id, merged: false, policeUnitId: unit ? unit.id : null };
  });

  const row = await getIncidentRow(pool, created.id);
  if (created.merged) {
    notify.fanout(row, 'duplicate_report_merged');
  } else {
    notify.fanout(row, 'incident_created', 'incident:new');
    notify.pushToResource('police', created.policeUnitId, {
      title: 'Road accident reported near you',
      body: pushText(row),
      data: { type: 'incident_new', incident_id: row.id },
    });
  }
  return { row, merged: created.merged };
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------
function canSee(user, row) {
  if (!user) return false;
  switch (user.role) {
    case 'dispatcher': case 'admin': return true;
    case 'police': return row.police_unit_id === user.police_unit_id;
    case 'ambulance': return row.ambulance_id === user.ambulance_id
      || extraAmbulances(row).some((e) => e.ambulance_id === user.ambulance_id);
    case 'hospital': return row.hospital_id === user.hospital_id
      || extraAmbulances(row).some((e) => e.hospital_id === user.hospital_id);
    default: return false;
  }
}

async function getIncidentForUser(id, user) {
  const row = await getIncidentRow(pool, id);
  if (!row) throw notFound('Incident not found');
  if (!user) return publicView(row); // a citizen holding the (unguessable) id sees only the public view
  if (!canSee(user, row)) throw forbidden('This incident is not assigned to you');
  return viewFor(row, user);
}

/** The staff view for one signed-in user. An extra ambulance crew sees its own state and ETA as "the" ambulance. */
const viewFor = (row, user) => staffView(row, user.role, { ambulanceId: user.ambulance_id, hospitalId: user.hospital_id });

async function listIncidents(user, { status = 'open', limit = 50, offset = 0 }) {
  const where = [];
  const params = [];
  if (status === 'open') where.push("i.status <> 'closed'");
  else if (status !== 'all') { params.push(status); where.push(`i.status = $${params.length}`); }

  if (user.role === 'police') { params.push(user.police_unit_id); where.push(`a.police_unit_id = $${params.length}`); }
  if (user.role === 'hospital') {
    params.push(user.hospital_id);
    const n = params.length;
    where.push(`(a.hospital_id = $${n} OR EXISTS (SELECT 1 FROM incident_extra_ambulances x
                 WHERE x.incident_id = i.id AND x.hospital_id = $${n} AND x.released_at IS NULL))`);
  }
  if (user.role === 'ambulance') {
    params.push(user.ambulance_id);
    const n = params.length;
    where.push(`(a.ambulance_id = $${n} OR EXISTS (SELECT 1 FROM incident_extra_ambulances x
                 WHERE x.incident_id = i.id AND x.ambulance_id = $${n} AND x.released_at IS NULL))`);
  }

  params.push(limit, offset);
  const { rows } = await query(
    `${INCIDENT_SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
     ORDER BY i.created_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`, params);
  return rows.map((r) => viewFor(r, user));
}

async function getTimeline(id, user) {
  const row = await getIncidentRow(pool, id);
  if (!row) throw notFound('Incident not found');
  if (!canSee(user, row)) throw forbidden('This incident is not assigned to you');
  const { rows } = await query(
    `SELECT su.id, su.event, su.actor_role, u.name AS actor_name, su.old_status, su.new_status, su.note, su.created_at
     FROM status_updates su LEFT JOIN users u ON u.id = su.actor_user_id
     WHERE su.incident_id = $1 ORDER BY su.created_at, su.id`, [id]);
  return rows;
}

async function getRecommendations(id) {
  const { recommendAmbulances, recommendPolice } = require('./dispatchService');
  const row = await getIncidentRow(pool, id);
  if (!row) throw notFound('Incident not found');
  const [ambulances, hospitals, police] = await Promise.all([recommendAmbulances(pool, id), recommendHospitals(pool, id), recommendPolice(pool, id)]);
  return { ambulances, hospitals, police };
}

// ---------------------------------------------------------------------------
// Police
// ---------------------------------------------------------------------------
function requirePoliceAssignment(as, user) {
  if (!as || as.police_unit_id !== user.police_unit_id) throw forbidden('This incident is not assigned to your unit');
}

const policeAccept = (id, user) => mutate(id, async (db) => {
  const as = await getAssignment(db, id);
  requirePoliceAssignment(as, user);
  if (as.police_state !== 'notified') throw conflict(`Already ${as.police_state}`, 'BAD_STATE');
  await db.query("UPDATE assignments SET police_state = 'accepted' WHERE incident_id = $1", [id]);
  await db.query('UPDATE police_units SET is_available = FALSE WHERE id = $1', [as.police_unit_id]);
  await setStatus(db, id, null, { actor: actorOf(user), event: 'police_accepted' });
  return { event: 'police_accepted' };
});

const policeDecline = (id, user, reason) => mutate(id, async (db) => {
  const as = await getAssignment(db, id);
  requirePoliceAssignment(as, user);
  if (!['notified', 'accepted'].includes(as.police_state)) throw conflict(`Cannot decline once ${as.police_state}`, 'BAD_STATE');
  const declined = [...as.declined_police_unit_ids, as.police_unit_id];
  const next = await nearestPoliceUnit(db, id, declined);
  // A unit that accepted was marked busy; handing the incident back must free it again.
  if (as.police_state === 'accepted') await db.query('UPDATE police_units SET is_available = TRUE WHERE id = $1', [as.police_unit_id]);
  await db.query(
    `UPDATE assignments SET police_unit_id = $2, police_state = $3, declined_police_unit_ids = $4,
            police_assigned_at = now(), police_escalated = FALSE
     WHERE incident_id = $1`, [id, next ? next.id : null, next ? 'notified' : null, declined]);
  await setStatus(db, id, null, {
    actor: actorOf(user), event: 'police_declined',
    note: `${reason || 'No reason given'}${next ? ` — reassigned to ${next.name}` : ' — no other unit available'}`,
  });
  // Nobody is alerted any more, so do not tell the citizen that police were notified.
  if (!next) await db.query("UPDATE incidents SET status = 'reported' WHERE id = $1 AND status = 'policeNotified'", [id]);
  return {
    event: 'police_declined',
    extra: { reassigned_to: next ? next.name : null },
    after: async (row) => {
      notify.tellResource('police', as.police_unit_id, 'incident:unassigned', { incident_id: id });
      if (next) await notify.pushToResource('police', next.id, { title: 'Road accident reported near you', body: pushText(row), data: { type: 'incident_new', incident_id: id } });
    },
  };
});

/**
 * A dispatcher alerts a police unit by hand: when automatic alerting found nobody, when the alerted unit is
 * silent, or when a better placed unit is known. A unit that has already accepted cannot be taken away.
 */
const assignPolice = (id, user, policeUnitId) => mutate(id, async (db) => {
  const as = await getAssignment(db, id);
  if (as && as.police_unit_id && ['accepted', 'onScene'].includes(as.police_state)) {
    throw conflict(`A police unit is already ${as.police_state === 'onScene' ? 'on scene' : 'on its way'}`, 'POLICE_ON_JOB');
  }
  const current = as ? as.police_unit_id : null;
  let unit;
  if (policeUnitId) {
    unit = (await db.query('SELECT id, name FROM police_units WHERE id = $1 AND is_active', [policeUnitId])).rows[0];
    if (!unit) throw notFound('Police unit not found');
    if (unit.id === current && as.police_state === 'notified') throw conflict('That unit is already alerted', 'ALREADY_ASSIGNED');
  } else {
    unit = await nearestPoliceUnit(db, id, current ? [current] : []);
    if (!unit) throw conflict('No police unit is available', 'NO_POLICE_AVAILABLE');
  }
  // A unit being replaced is remembered as passed over, so automatic escalation never hands the incident back to it.
  const before = (as && as.declined_police_unit_ids) || [];
  const declined = current && current !== unit.id ? [...before, current] : before;
  await db.query(
    `INSERT INTO assignments (incident_id, police_unit_id, police_state, police_assigned_at, declined_police_unit_ids, police_escalated)
     VALUES ($1, $2, 'notified', now(), $3::uuid[], FALSE)
     ON CONFLICT (incident_id) DO UPDATE SET police_unit_id = EXCLUDED.police_unit_id, police_state = 'notified',
       police_assigned_at = now(), declined_police_unit_ids = EXCLUDED.declined_police_unit_ids, police_escalated = FALSE`,
    [id, unit.id, declined]);
  await setStatus(db, id, 'policeNotified', {
    actor: actorOf(user), event: 'police_assigned',
    note: `${unit.name}${current && current !== unit.id ? ' (replaces the previous unit)' : ''}`,
  });
  return {
    event: 'police_assigned',
    after: async (row) => {
      if (current && current !== unit.id) notify.tellResource('police', current, 'incident:unassigned', { incident_id: id });
      await notify.pushToResource('police', unit.id, { title: 'Road accident reported near you', body: pushText(row), data: { type: 'incident_new', incident_id: id } });
    },
  };
});

const policeOnScene = (id, user) => mutate(id, async (db) => {
  const as = await getAssignment(db, id);
  requirePoliceAssignment(as, user);
  if (!['notified', 'accepted'].includes(as.police_state)) throw conflict(`Already ${as.police_state}`, 'BAD_STATE');
  await db.query("UPDATE assignments SET police_state = 'onScene' WHERE incident_id = $1", [id]);
  await db.query('UPDATE police_units SET is_available = FALSE WHERE id = $1', [as.police_unit_id]);
  await setStatus(db, id, 'policeOnScene', { actor: actorOf(user), event: 'police_on_scene' });
  return { event: 'police_on_scene' };
});

const sceneUpdate = (id, user, { verified_victim_count, hazard_notes, severity }) => mutate(id, async (db) => {
  const as = await getAssignment(db, id);
  requirePoliceAssignment(as, user);
  if (!as.police_state || as.police_state === 'notified') throw conflict('Accept the incident before updating the scene', 'BAD_STATE');
  await db.query(
    `UPDATE incidents SET verified_victim_count = COALESCE($2, verified_victim_count),
            hazard_notes = COALESCE($3, hazard_notes), severity = COALESCE($4, severity),
            severity_confirmed = severity_confirmed OR ($4::text IS NOT NULL),
            victim_count = COALESCE($2, victim_count)
     WHERE id = $1`, [id, verified_victim_count ?? null, hazard_notes ?? null, severity ?? null]);
  const bits = [];
  if (verified_victim_count != null) bits.push(`victims=${verified_victim_count}`);
  if (severity) bits.push(`severity=${severity}`);
  if (hazard_notes) bits.push('hazard notes updated');
  await setStatus(db, id, null, { actor: actorOf(user), event: 'scene_updated', note: bits.join(', ') });
  return { event: 'scene_updated' };
});

const policeClear = (id, user) => mutate(id, async (db) => {
  const as = await getAssignment(db, id);
  requirePoliceAssignment(as, user);
  if (as.police_state !== 'onScene') throw conflict('Mark yourself on scene before clearing it', 'BAD_STATE');
  await db.query("UPDATE assignments SET police_state = 'cleared' WHERE incident_id = $1", [id]);
  await db.query('UPDATE police_units SET is_available = TRUE WHERE id = $1', [as.police_unit_id]);
  await setStatus(db, id, null, { actor: actorOf(user), event: 'scene_cleared' });
  return { event: 'scene_cleared' };
});

const recordCaseReference = (id, user, referenceNumber) => mutate(id, async (db) => {
  const as = await getAssignment(db, id);
  requirePoliceAssignment(as, user);
  await db.query(
    `INSERT INTO case_references (incident_id, reference_number, recorded_by) VALUES ($1, $2, $3)
     ON CONFLICT (incident_id) DO UPDATE SET reference_number = EXCLUDED.reference_number,
       recorded_by = EXCLUDED.recorded_by, recorded_at = now()`, [id, referenceNumber, user.id]);
  await setStatus(db, id, null, { actor: actorOf(user), event: 'case_reference_recorded', note: referenceNumber });
  return { event: 'case_reference_recorded' };
}, { allowClosed: true });

// ---------------------------------------------------------------------------
// Dispatcher: ambulance, hospital, close
// ---------------------------------------------------------------------------
const assignAmbulance = (id, user, ambulanceId, { force = false } = {}) => mutate(id, async (db) => {
  const inc = (await db.query('SELECT status FROM incidents WHERE id = $1', [id])).rows[0];
  if (['admitted'].includes(inc.status)) throw conflict('Patient already admitted', 'BAD_STATE');
  const as = await getAssignment(db, id);
  if (as && as.ambulance_id && as.ambulance_id === ambulanceId) throw conflict('That ambulance is already assigned', 'ALREADY_ASSIGNED');
  if (as && as.ambulance_id && AMBULANCE_COMMITTED_STATES.includes(as.ambulance_state) && !force) {
    throw conflict(`The assigned ambulance is already ${as.ambulance_state}. Reassigning would strand its crew; resend with force if it has really broken down.`, 'AMBULANCE_ON_JOB');
  }

  // Claim atomically: only one dispatcher can win a given ambulance.
  let claimed;
  if (ambulanceId) {
    claimed = (await db.query(
      'UPDATE ambulances SET is_available = FALSE WHERE id = $1 AND is_available AND is_active RETURNING id, plate_number', [ambulanceId])).rows[0];
    if (!claimed) throw conflict('That ambulance is not available', 'AMBULANCE_UNAVAILABLE');
  } else {
    claimed = (await db.query(
      `UPDATE ambulances SET is_available = FALSE WHERE id = (
         SELECT a.id FROM ambulances a, incidents i
         WHERE i.id = $1 AND a.is_active AND a.is_available AND a.location IS NOT NULL
         ORDER BY ${AMBULANCE_ORDER_SQL} LIMIT 1 FOR UPDATE OF a SKIP LOCKED)
       RETURNING id, plate_number`, [id])).rows[0];
    if (!claimed) throw conflict('No ambulance is currently available', 'NO_AMBULANCE_AVAILABLE');
  }

  const { minutes: eta, source: etaSource } = await etaAmbulanceToScene(db, claimed.id, id);

  if (as && as.ambulance_id) await db.query('UPDATE ambulances SET is_available = TRUE WHERE id = $1', [as.ambulance_id]);
  await db.query(
    `INSERT INTO assignments (incident_id, ambulance_id, ambulance_state, ambulance_eta_minutes, ambulance_eta_source, ambulance_assigned_at)
     VALUES ($1, $2, 'assigned', $3, $4, now())
     ON CONFLICT (incident_id) DO UPDATE SET ambulance_id = EXCLUDED.ambulance_id, ambulance_state = 'assigned',
       ambulance_eta_minutes = EXCLUDED.ambulance_eta_minutes, ambulance_eta_source = EXCLUDED.ambulance_eta_source,
       ambulance_assigned_at = now()`, [id, claimed.id, eta, etaSource]);
  await db.query('UPDATE incidents SET ambulance_alert_at = NULL WHERE id = $1', [id]);
  await setStatus(db, id, 'ambulanceAssigned', {
    actor: actorOf(user), event: as && as.ambulance_id ? 'ambulance_reassigned' : 'ambulance_assigned',
    note: `${claimed.plate_number}${force && as && as.ambulance_id ? ' (forced reassignment)' : ''}`,
  });
  return {
    event: 'ambulance_assigned',
    extra: { eta_minutes: eta, eta_source: etaSource },
    after: async (row) => {
      if (as && as.ambulance_id) notify.tellResource('ambulance', as.ambulance_id, 'incident:unassigned', { incident_id: id });
      await notify.pushToResource('ambulance', claimed.id, { title: 'New emergency job', body: pushText(row), data: { type: 'job_assigned', incident_id: id } });
      // Tell the person who reported it, the first time an ambulance is sent (only reports that carry a number).
      if (config.smsFollowup && row.reporter_phone && !(as && as.ambulance_id)) {
        if (!row.is_practice) void sendSms(row.reporter_phone, `RoadLink: an ambulance is on the way to your report ${row.reference_number}${eta ? `, about ${eta} min away` : ''}.`);
      }
    },
  };
});

const assignHospital = (id, user, hospitalId) => mutate(id, async (db) => {
  const as = await getAssignment(db, id);
  if (as && as.hospital_state === 'admitted') throw conflict('Patient already admitted', 'BAD_STATE');

  let chosen = hospitalId;
  if (!chosen) {
    const [best] = await recommendHospitals(db, id, 1);
    if (!best) throw conflict('No active hospital is configured', 'NO_HOSPITAL');
    chosen = best.id;
  }
  const h = (await db.query(
    `SELECT h.id, h.name, h.trauma_bays_free, ST_Distance(h.location, i.location) AS m,
            ST_Y(h.location::geometry) AS hlat, ST_X(h.location::geometry) AS hlng,
            ST_Y(i.location::geometry) AS ilat, ST_X(i.location::geometry) AS ilng
     FROM hospitals h, incidents i WHERE h.id = $1 AND h.is_active AND i.id = $2`, [chosen, id])).rows[0];
  if (!h) throw notFound('Hospital not found or inactive');

  // Time to reach the scene (if an ambulance is already on its way) plus scene -> hospital.
  const leg = await routeMinutes({ lat: h.ilat, lng: h.ilng }, { lat: h.hlat, lng: h.hlng }, h.m);
  const eta = (as && as.ambulance_eta_minutes ? as.ambulance_eta_minutes : 0) + leg.minutes;
  const changed = as && as.hospital_id && as.hospital_id !== h.id;
  // A bay the previous hospital held for this patient goes back on its free count.
  if (changed && as.bay_reserved && as.hospital_state !== 'admitted') await releaseBay(db, as.hospital_id);

  await db.query(
    `INSERT INTO assignments (incident_id, hospital_id, hospital_state, hospital_eta_minutes, hospital_eta_source, hospital_assigned_at)
     VALUES ($1, $2, 'notified', $3, $4, now())
     ON CONFLICT (incident_id) DO UPDATE SET hospital_id = EXCLUDED.hospital_id, hospital_state = 'notified',
       hospital_eta_minutes = EXCLUDED.hospital_eta_minutes, hospital_eta_source = EXCLUDED.hospital_eta_source,
       hospital_assigned_at = now(),
       bay_reserved = CASE WHEN assignments.hospital_id = EXCLUDED.hospital_id THEN assignments.bay_reserved ELSE FALSE END,
       hospital_note = NULL`, [id, h.id, eta, leg.source]);
  await setStatus(db, id, 'hospitalNotified', {
    actor: actorOf(user), event: changed ? 'hospital_reassigned' : 'hospital_notified', note: h.name,
  });
  return {
    event: 'hospital_notified',
    extra: { eta_minutes: eta, eta_source: leg.source, warnings: h.trauma_bays_free === 0 ? ['This hospital reports no free trauma bays'] : [] },
    after: async (row) => {
      if (changed) notify.tellResource('hospital', as.hospital_id, 'incident:unassigned', { incident_id: id });
      await notify.pushToResource('hospital', h.id, {
        title: 'Incoming trauma patient(s)', body: `${pushText(row)} — ETA ~${eta} min`, data: { type: 'hospital_notice', incident_id: id },
      });
    },
  };
});

const AMBULANCE_EVENTS = {
  enRoute: ['ambulanceEnRoute', 'ambulance_en_route'],
  onScene: ['ambulanceOnScene', 'ambulance_on_scene'],
  transporting: ['transporting', 'ambulance_transporting'],
  arrived: [null, 'ambulance_arrived_at_hospital'], // the headline status moves on when the hospital admits
};

const ambulanceStatus = (id, user, state) => mutate(id, async (db) => {
  const as = await getAssignment(db, id);
  if (!as || as.ambulance_id !== user.ambulance_id) {
    // Not the lead crew: it may be one of the extra crews, which move through the same states on their own.
    const extra = await getExtraAmbulance(db, id, user.ambulance_id);
    if (!extra) throw forbidden('This incident is not assigned to your ambulance');
    if (rank(AMBULANCE_STATES, state) <= rank(AMBULANCE_STATES, extra.state)) throw conflict(`Status is already ${extra.state}`, 'BAD_STATE');
    await db.query('UPDATE incident_extra_ambulances SET state = $2 WHERE id = $1', [extra.id, state]);
    const [status, event] = AMBULANCE_EVENTS[state];
    // The citizen's headline still moves forward: whichever crew reaches the scene first is "the ambulance on scene".
    await setStatus(db, id, status, { actor: actorOf(user), event, note: `${extra.plate_number} (additional ambulance)` });
    return { event };
  }
  if (rank(AMBULANCE_STATES, state) <= rank(AMBULANCE_STATES, as.ambulance_state)) {
    throw conflict(`Status is already ${as.ambulance_state}`, 'BAD_STATE');
  }
  await db.query('UPDATE assignments SET ambulance_state = $2 WHERE incident_id = $1', [id, state]);
  const [status, event] = AMBULANCE_EVENTS[state];
  await setStatus(db, id, status, { actor: actorOf(user), event });
  return { event };
});

// UC9 / FR9: the crew records the patient's vitals. Every reading is kept and the newest one travels
// with the incident to the dispatcher and the receiving hospital.
const recordVitals = (id, user, v) => mutate(id, async (db) => {
  const as = await getAssignment(db, id);
  const lead = as && as.ambulance_id === user.ambulance_id;
  if (!lead && !(await getExtraAmbulance(db, id, user.ambulance_id))) throw forbidden('This incident is not assigned to your ambulance');
  await db.query(
    `INSERT INTO patient_vitals (incident_id, ambulance_id, recorded_by, pulse_bpm, systolic_bp, diastolic_bp, spo2_percent, consciousness)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [id, user.ambulance_id, user.id, v.pulse_bpm ?? null, v.systolic_bp ?? null, v.diastolic_bp ?? null,
      v.spo2_percent ?? null, v.consciousness ?? null]);
  // The values are deliberately NOT written to the timeline: the assigned police unit can read the
  // timeline but must not see clinical data (NFR6).
  await setStatus(db, id, null, { actor: actorOf(user), event: 'vitals_recorded' });
  return { event: 'vitals_recorded' };
});

/** Every reading for an incident, newest first. Dispatch, the assigned crew and the assigned hospital only. */
async function getVitals(id, user) {
  const row = await getIncidentRow(pool, id);
  if (!row) throw notFound('Incident not found');
  if (!VITALS_AUDIENCES.includes(user.role) || !canSee(user, row)) throw forbidden('You may not view patient vitals for this incident');
  const { rows } = await query(
    `SELECT pv.id, pv.pulse_bpm, pv.systolic_bp, pv.diastolic_bp, pv.spo2_percent, pv.consciousness,
            pv.recorded_at, u.name AS recorded_by
     FROM patient_vitals pv LEFT JOIN users u ON u.id = pv.recorded_by
     WHERE pv.incident_id = $1 ORDER BY pv.recorded_at DESC, pv.id DESC`, [id]);
  return rows.map((r) => ({ ...r, recorded_at: new Date(r.recorded_at).toISOString() }));
}

/**
 * Every patient of this incident heading to the user's hospital: the lead crew's (in `assignments`) and any additional
 * crew sent there. A hospital sees one card per incident, so its actions apply to all of them together.
 */
async function hospitalTargets(db, id, user) {
  const out = [];
  const as = await getAssignment(db, id);
  if (as && as.hospital_id === user.hospital_id) {
    out.push({ table: 'assignments', key: 'incident_id', keyValue: id, state: as.hospital_state, bay: as.bay_reserved, ambulanceId: as.ambulance_id, lead: true });
  }
  const { rows } = await db.query(
    `SELECT x.id, x.hospital_state, x.bay_reserved, x.ambulance_id, a.plate_number
     FROM incident_extra_ambulances x JOIN ambulances a ON a.id = x.ambulance_id
     WHERE x.incident_id = $1 AND x.hospital_id = $2 AND x.released_at IS NULL ORDER BY x.id FOR UPDATE OF x`, [id, user.hospital_id]);
  for (const x of rows) {
    out.push({ table: 'incident_extra_ambulances', key: 'id', keyValue: x.id, state: x.hospital_state, bay: x.bay_reserved, ambulanceId: x.ambulance_id, lead: false, plate: x.plate_number });
  }
  if (!out.length) throw forbidden('This incident is not assigned to your hospital');
  return out;
}

// `table` and `key` only ever come from hospitalTargets, never from a request.
const setTarget = (db, t, sets, params = []) => db.query(`UPDATE ${t.table} SET ${sets} WHERE ${t.key} = $1`, [t.keyValue, ...params]);
const crewNote = (ts) => {
  const extra = ts.filter((t) => !t.lead).map((t) => t.plate);
  return extra.length ? `${ts.some((t) => t.lead) ? 'lead crew and ' : ''}${extra.join(', ')} (additional)` : null;
};

/** Take one bay off the hospital's free count for this patient. Throws NO_FREE_BAY when none is free. */
async function takeBay(db, t, hospitalId) {
  const took = await db.query(
    `UPDATE hospitals SET trauma_bays_free = trauma_bays_free - 1, capacity_updated_at = now()
     WHERE id = $1 AND trauma_bays_free > 0 RETURNING trauma_bays_free`, [hospitalId]);
  if (!took.rows[0]) throw conflict('No trauma bay is free. Update your capacity, or turn the patient away so dispatch picks another hospital.', 'NO_FREE_BAY');
  await setTarget(db, t, 'bay_reserved = TRUE');
}

/** Give a held bay back (never above the hospital's total). */
async function releaseBay(db, hospitalId) {
  await db.query(
    `UPDATE hospitals SET trauma_bays_free = LEAST(trauma_bays_total, trauma_bays_free + 1), capacity_updated_at = now()
     WHERE id = $1`, [hospitalId]);
}

const turnedAway = (ts) => ts.every((t) => t.state === 'diverted');

const hospitalAcknowledge = (id, user, { reserveBay = false } = {}) => mutate(id, async (db) => {
  const ts = await hospitalTargets(db, id, user);
  if (turnedAway(ts)) throw conflict('Your hospital turned this patient away', 'BAD_STATE');
  const pending = ts.filter((t) => t.state === 'notified');
  if (!pending.length) throw conflict(`Already ${ts.find((t) => t.state !== 'diverted').state}`, 'BAD_STATE');
  for (const t of pending) {
    if (reserveBay && !t.bay) await takeBay(db, t, user.hospital_id);
    await setTarget(db, t, "hospital_state = 'acknowledged'");
  }
  const note = [reserveBay ? 'Trauma bay reserved' : null, crewNote(pending)].filter(Boolean).join('; ') || null;
  await setStatus(db, id, null, { actor: actorOf(user), event: 'hospital_acknowledged', note });
  return { event: 'hospital_acknowledged' };
});

/** Hold a trauma bay for each incoming patient, after acknowledging. The crews and dispatch see "bay ready". */
const hospitalReserveBay = (id, user) => mutate(id, async (db) => {
  const ts = await hospitalTargets(db, id, user);
  if (turnedAway(ts)) throw conflict('Your hospital turned this patient away', 'BAD_STATE');
  const open = ts.filter((t) => !['admitted', 'diverted'].includes(t.state));
  if (!open.length) throw conflict('Already admitted', 'BAD_STATE');
  const need = open.filter((t) => !t.bay);
  if (!need.length) throw conflict('A bay is already reserved for this patient', 'ALREADY_RESERVED');
  for (const t of need) await takeBay(db, t, user.hospital_id);
  await setStatus(db, id, null, { actor: actorOf(user), event: 'hospital_bay_reserved', note: crewNote(need) });
  return { event: 'hospital_bay_reserved' };
});

/**
 * The hospital cannot take these patients (no bay, no surgeon, theatre down). Any bay it held is given back and dispatch
 * is told at once so it can send the crews elsewhere. The hospital stays on the record until dispatch picks another.
 */
const hospitalDivert = (id, user, reason) => mutate(id, async (db) => {
  const ts = (await hospitalTargets(db, id, user)).filter((t) => t.state !== 'admitted');
  if (!ts.length) throw conflict('Already admitted', 'BAD_STATE');
  for (const t of ts) {
    if (t.bay) await releaseBay(db, user.hospital_id);
    await setTarget(db, t, "hospital_state = 'diverted', bay_reserved = FALSE, hospital_note = $2", [reason]);
  }
  await setStatus(db, id, null, { actor: actorOf(user), event: 'hospital_diverted', note: [reason, crewNote(ts)].filter(Boolean).join('; ') });
  return {
    event: 'hospital_diverted',
    after: async () => {
      const { rows: [h] } = await query('SELECT name FROM hospitals WHERE id = $1', [user.hospital_id]);
      // The crews carrying the patients must hear this even if the app is closed.
      for (const t of ts) {
        if (!t.ambulanceId) continue;
        await notify.pushToResource('ambulance', t.ambulanceId, {
          title: 'Hospital cannot take the patient', body: `${h ? h.name : 'The hospital'}: ${reason}. Dispatch is choosing another.`,
          data: { type: 'hospital_diverted', incident_id: id },
        });
      }
    },
  };
});

const hospitalAdmit = (id, user) => mutate(id, async (db) => {
  const ts = await hospitalTargets(db, id, user);
  if (turnedAway(ts)) throw conflict('Your hospital turned this patient away', 'BAD_STATE');
  const due = ts.filter((t) => !['admitted', 'diverted'].includes(t.state));
  if (!due.length) throw conflict('Already admitted', 'BAD_STATE');
  for (const t of due) await setTarget(db, t, "hospital_state = 'admitted'");
  // The headline moves to "admitted" with the lead crew's patient; an additional crew's patient is logged only.
  await setStatus(db, id, due.some((t) => t.lead) ? 'admitted' : null, { actor: actorOf(user), event: 'patient_admitted', note: crewNote(due) });
  return { event: 'patient_admitted' };
});

const closeIncident = (id, user, { outcome = 'completed', note }) => mutate(id, async (db) => {
  const inc = (await db.query('SELECT status FROM incidents WHERE id = $1', [id])).rows[0];
  if (outcome === 'completed' && inc.status !== 'admitted') {
    throw conflict('The hospital has not confirmed admission. Close as no_transport, false_alarm or cancelled instead.', 'NOT_ADMITTED');
  }
  const as = await getAssignment(db, id);
  if (as && as.ambulance_id) await db.query('UPDATE ambulances SET is_available = TRUE WHERE id = $1', [as.ambulance_id]);
  const extras = (await db.query(
    `UPDATE incident_extra_ambulances SET released_at = now() WHERE incident_id = $1 AND released_at IS NULL
     RETURNING ambulance_id, hospital_id, hospital_state, bay_reserved`, [id])).rows;
  if (extras.length) await db.query('UPDATE ambulances SET is_available = TRUE WHERE id = ANY($1::uuid[])', [extras.map((e) => e.ambulance_id)]);
  for (const e of extras) if (e.bay_reserved && e.hospital_state !== 'admitted') await releaseBay(db, e.hospital_id);
  // A bay held for a patient who never arrived goes back on the hospital's free count.
  if (as && as.bay_reserved && as.hospital_state !== 'admitted') {
    await releaseBay(db, as.hospital_id);
    await db.query('UPDATE assignments SET bay_reserved = FALSE WHERE incident_id = $1', [id]);
  }
  if (as && as.police_unit_id && ['accepted', 'onScene'].includes(as.police_state)) {
    await db.query("UPDATE assignments SET police_state = 'cleared' WHERE incident_id = $1", [id]);
    await db.query('UPDATE police_units SET is_available = TRUE WHERE id = $1', [as.police_unit_id]);
  }
  await setStatus(db, id, 'closed', { actor: actorOf(user), event: `incident_closed_${outcome}`, note });
  await db.query('UPDATE incidents SET closed_at = now() WHERE id = $1', [id]);
  return {
    event: 'incident_closed',
    after: async (row) => {
      if (config.smsFollowup && row.reporter_phone) {
        if (!row.is_practice) void sendSms(row.reporter_phone, `RoadLink: your report ${row.reference_number} is now closed. Thank you for reporting.`);
      }
      // A hospital that only received an additional crew is no longer on the record, so tell it directly.
      for (const e of extras) {
        if (e.hospital_id && e.hospital_id !== (as && as.hospital_id)) notify.tellResource('hospital', e.hospital_id, 'incident:unassigned', { incident_id: id });
      }
      const crews = [...(as && as.ambulance_id ? [as.ambulance_id] : []), ...extras.map((e) => e.ambulance_id)];
      for (const ambulanceId of crews) {
        // Extra crews are no longer on the record, so the normal fan-out does not reach them.
        if (ambulanceId !== (as && as.ambulance_id)) notify.tellResource('ambulance', ambulanceId, 'incident:unassigned', { incident_id: id });
        if (outcome !== 'completed') {
          await notify.pushToResource('ambulance', ambulanceId, { title: 'Job cancelled', body: `${row.reference_number} was closed (${outcome})`, data: { type: 'job_cancelled', incident_id: id } });
        }
      }
    },
  };
});

// ---------------------------------------------------------------------------
// More than one ambulance (a bus crash, a multi-car pile-up)
// ---------------------------------------------------------------------------
async function getExtraAmbulance(db, incidentId, ambulanceId) {
  if (!ambulanceId) return null;
  const { rows } = await db.query(
    `SELECT x.*, a.plate_number FROM incident_extra_ambulances x JOIN ambulances a ON a.id = x.ambulance_id
     WHERE x.incident_id = $1 AND x.ambulance_id = $2 AND x.released_at IS NULL FOR UPDATE OF x`, [incidentId, ambulanceId]);
  return rows[0] || null;
}

/** Driving time from an ambulance's last position to the scene. */
async function etaAmbulanceToScene(db, ambulanceId, incidentId) {
  const r = (await db.query(
    `SELECT ST_Distance(a.location, i.location) AS m,
            ST_Y(a.location::geometry) AS alat, ST_X(a.location::geometry) AS alng,
            ST_Y(i.location::geometry) AS ilat, ST_X(i.location::geometry) AS ilng
     FROM ambulances a, incidents i WHERE a.id = $1 AND i.id = $2`, [ambulanceId, incidentId])).rows[0];
  if (!r || r.m == null) return { minutes: null, source: 'estimate' };
  return routeMinutes({ lat: r.alat, lng: r.alng }, { lat: r.ilat, lng: r.ilng }, r.m);
}

/**
 * Send one more ambulance to an incident that already has its lead crew. Picks the nearest free one unless the
 * dispatcher names it. The extra crew sees the job in its app and moves through the same states independently.
 */
const assignExtraAmbulance = (id, user, ambulanceId) => mutate(id, async (db) => {
  const inc = (await db.query('SELECT status FROM incidents WHERE id = $1', [id])).rows[0];
  if (inc.status === 'admitted') throw conflict('Patient already admitted', 'BAD_STATE');
  const as = await getAssignment(db, id);
  if (!as || !as.ambulance_id) throw conflict('Assign the first ambulance before adding more', 'NO_LEAD_AMBULANCE');
  const { rows: [{ n }] } = await db.query(
    'SELECT count(*)::int AS n FROM incident_extra_ambulances WHERE incident_id = $1 AND released_at IS NULL', [id]);
  if (n >= MAX_EXTRA_AMBULANCES) throw conflict(`At most ${MAX_EXTRA_AMBULANCES + 1} ambulances can be sent to one incident`, 'TOO_MANY_AMBULANCES');

  let claimed;
  if (ambulanceId) {
    claimed = (await db.query(
      'UPDATE ambulances SET is_available = FALSE WHERE id = $1 AND is_available AND is_active RETURNING id, plate_number', [ambulanceId])).rows[0];
    if (!claimed) throw conflict('That ambulance is not available', 'AMBULANCE_UNAVAILABLE');
  } else {
    claimed = (await db.query(
      `UPDATE ambulances SET is_available = FALSE WHERE id = (
         SELECT a.id FROM ambulances a, incidents i
         WHERE i.id = $1 AND a.is_active AND a.is_available AND a.location IS NOT NULL
         ORDER BY ${AMBULANCE_ORDER_SQL} LIMIT 1 FOR UPDATE OF a SKIP LOCKED)
       RETURNING id, plate_number`, [id])).rows[0];
    if (!claimed) throw conflict('No ambulance is currently available', 'NO_AMBULANCE_AVAILABLE');
  }
  const { minutes: eta, source } = await etaAmbulanceToScene(db, claimed.id, id);
  await db.query(
    `INSERT INTO incident_extra_ambulances (incident_id, ambulance_id, eta_minutes, eta_source) VALUES ($1, $2, $3, $4)`,
    [id, claimed.id, eta, source]);
  await setStatus(db, id, null, { actor: actorOf(user), event: 'extra_ambulance_assigned', note: `${claimed.plate_number} (ambulance ${n + 2})` });
  return {
    event: 'extra_ambulance_assigned',
    extra: { ambulance_id: claimed.id, plate_number: claimed.plate_number, eta_minutes: eta, eta_source: source },
    after: async (row) => {
      await notify.pushToResource('ambulance', claimed.id, { title: 'New emergency job (additional ambulance)', body: pushText(row), data: { type: 'job_assigned', incident_id: id } });
    },
  };
});

/** Stand an extra crew down (not needed after all, or needed elsewhere). The ambulance becomes free again. */
const releaseExtraAmbulance = (id, user, ambulanceId) => mutate(id, async (db) => {
  const extra = await getExtraAmbulance(db, id, ambulanceId);
  if (!extra) throw notFound('That ambulance is not an additional ambulance on this incident');
  if (['transporting', 'arrived'].includes(extra.state)) throw conflict('That crew is carrying a patient', 'AMBULANCE_ON_JOB');
  await db.query('UPDATE incident_extra_ambulances SET released_at = now() WHERE id = $1', [extra.id]);
  await db.query('UPDATE ambulances SET is_available = TRUE WHERE id = $1', [ambulanceId]);
  if (extra.bay_reserved && extra.hospital_state !== 'admitted') await releaseBay(db, extra.hospital_id);
  await setStatus(db, id, null, { actor: actorOf(user), event: 'extra_ambulance_released', note: extra.plate_number });
  return {
    event: 'extra_ambulance_released',
    after: async (row) => {
      notify.tellResource('ambulance', ambulanceId, 'incident:unassigned', { incident_id: id });
      if (extra.hospital_id && extra.hospital_id !== row.hospital_id
        && !extraAmbulances(row).some((e) => e.hospital_id === extra.hospital_id)) {
        notify.tellResource('hospital', extra.hospital_id, 'incident:unassigned', { incident_id: id });
      }
      await notify.pushToResource('ambulance', ambulanceId, { title: 'Stand down', body: `You are no longer needed at ${row.reference_number}`, data: { type: 'job_cancelled', incident_id: id } });
    },
  };
});

/**
 * Send an additional crew's patient to a hospital of its own (several patients from one crash, spread over several
 * emergency departments). Same flow as the lead hospital: notified, acknowledged (optionally with a bay), admitted.
 */
const assignExtraHospital = (id, user, ambulanceId, hospitalId) => mutate(id, async (db) => {
  const extra = await getExtraAmbulance(db, id, ambulanceId);
  if (!extra) throw notFound('That ambulance is not an additional ambulance on this incident');
  if (extra.hospital_state === 'admitted') throw conflict('That patient is already admitted', 'BAD_STATE');
  const h = (await db.query(
    `SELECT h.id, h.name, h.trauma_bays_free, ST_Distance(h.location, i.location) AS m,
            ST_Y(h.location::geometry) AS hlat, ST_X(h.location::geometry) AS hlng,
            ST_Y(i.location::geometry) AS ilat, ST_X(i.location::geometry) AS ilng
     FROM hospitals h, incidents i WHERE h.id = $1 AND h.is_active AND i.id = $2`, [hospitalId, id])).rows[0];
  if (!h) throw notFound('Hospital not found or inactive');
  const leg = await routeMinutes({ lat: h.ilat, lng: h.ilng }, { lat: h.hlat, lng: h.hlng }, h.m);
  const eta = (extra.eta_minutes || 0) + leg.minutes;
  const previous = extra.hospital_id;
  const changed = previous && previous !== h.id;
  if (changed && extra.bay_reserved) await releaseBay(db, previous);
  await db.query(
    `UPDATE incident_extra_ambulances SET hospital_id = $2, hospital_state = 'notified', hospital_eta_minutes = $3,
            hospital_assigned_at = now(), hospital_note = NULL,
            bay_reserved = CASE WHEN hospital_id = $2 THEN bay_reserved ELSE FALSE END
     WHERE id = $1`, [extra.id, h.id, eta]);
  await setStatus(db, id, 'hospitalNotified', {
    actor: actorOf(user), event: changed ? 'hospital_reassigned' : 'hospital_notified', note: `${h.name} for ${extra.plate_number}`,
  });
  return {
    event: 'hospital_notified',
    extra: { eta_minutes: eta, eta_source: leg.source, warnings: h.trauma_bays_free === 0 ? ['This hospital reports no free trauma bays'] : [] },
    after: async (row) => {
      if (changed && previous !== row.hospital_id && !extraAmbulances(row).some((e) => e.hospital_id === previous)) {
        notify.tellResource('hospital', previous, 'incident:unassigned', { incident_id: id });
      }
      await notify.pushToResource('hospital', h.id, {
        title: 'Incoming trauma patient', body: `${pushText(row)}, ${extra.plate_number}, ETA about ${eta} min`, data: { type: 'hospital_notice', incident_id: id },
      });
    },
  };
});

// ---------------------------------------------------------------------------
// Dispatcher notes and the shift handover
// ---------------------------------------------------------------------------
const NOTE_SELECT = `SELECT n.id, n.body, n.follow_up, n.created_at, n.done_at, au.name AS author, du.name AS done_by
  FROM incident_notes n LEFT JOIN users au ON au.id = n.author_id LEFT JOIN users du ON du.id = n.done_by`;
const noteOut = (r) => ({ ...r, created_at: new Date(r.created_at).toISOString(), done_at: r.done_at ? new Date(r.done_at).toISOString() : null });

async function listNotes(id) {
  const { rows: [inc] } = await query('SELECT 1 FROM incidents WHERE id = $1', [id]);
  if (!inc) throw notFound('Incident not found');
  const { rows } = await query(`${NOTE_SELECT} WHERE n.incident_id = $1 ORDER BY n.created_at, n.id`, [id]);
  return rows.map(noteOut);
}

/** A dispatcher's note. The timeline records that it was added, never the text (police and hospitals read the timeline). */
const addNote = (id, user, { body, follow_up: followUp = false }) => mutate(id, async (db) => {
  const { rows: [n] } = await db.query(
    'INSERT INTO incident_notes (incident_id, author_id, body, follow_up) VALUES ($1, $2, $3, $4) RETURNING id', [id, user.id, body, followUp]);
  await setStatus(db, id, null, { actor: actorOf(user), event: 'dispatch_note_added', note: followUp ? 'Follow-up added' : null });
  return { event: 'dispatch_note_added', extra: { note_id: n.id } };
}, { allowClosed: true });

/** Tick a follow-up off (or reopen it). */
const setNoteDone = (id, user, noteId, done) => mutate(id, async (db) => {
  const { rows: [n] } = await db.query(
    `UPDATE incident_notes SET done_at = CASE WHEN $3 THEN now() ELSE NULL END, done_by = CASE WHEN $3 THEN $4::uuid ELSE NULL END
     WHERE id = $1 AND incident_id = $2 AND follow_up RETURNING id`, [noteId, id, done, user.id]);
  if (!n) throw notFound('No such follow-up on this incident');
  await setStatus(db, id, null, { actor: actorOf(user), event: done ? 'dispatch_followup_done' : 'dispatch_followup_reopened' });
  return { event: done ? 'dispatch_followup_done' : 'dispatch_followup_reopened' };
}, { allowClosed: true });

/**
 * What the next shift needs: every open incident with what it still lacks, and every follow-up nobody has ticked off
 * (on closed incidents too, since a promise to call someone back outlives the incident).
 */
async function handover(user) {
  const open = await listIncidents(user, { status: 'open', limit: 200 });
  const { rows } = await query(
    `${NOTE_SELECT.replace('SELECT n.id', 'SELECT i.id AS incident_id, i.reference_number, i.status, i.severity, n.id')}
     JOIN incidents i ON i.id = n.incident_id
     WHERE n.follow_up AND n.done_at IS NULL ORDER BY n.created_at`);
  return { generated_at: new Date().toISOString(), open, followups: rows.map(noteOut) };
}

// ---------------------------------------------------------------------------
// Escalation: a police unit that never answers must not stall an emergency
// ---------------------------------------------------------------------------
/**
 * Find incidents whose alerted police unit has neither accepted nor declined within
 * config.policeAckTimeoutMin and pass them to the next nearest unit. When no other unit exists, tell
 * dispatch once (police_unresponsive) so a human can phone someone. Safe to run on several server
 * instances at once: each incident is locked with SKIP LOCKED, so only one instance acts on it.
 * Returns the number of incidents it escalated.
 */
async function escalateUnresponsivePolice() {
  const timeoutSecs = Math.max(1, Math.round(config.policeAckTimeoutMin * 60));
  const { rows: due } = await query(
    `SELECT a.incident_id FROM assignments a JOIN incidents i ON i.id = a.incident_id
     WHERE a.police_state = 'notified' AND NOT a.police_escalated AND i.status <> 'closed'
       AND a.police_assigned_at < now() - make_interval(secs => $1::int)`, [timeoutSecs]);

  let escalated = 0;
  for (const { incident_id: id } of due) {
    const system = { actor_user_id: null, actor_role: 'system' };
    const result = await withTransaction(async (db) => {
      const locked = await db.query("SELECT 1 FROM incidents WHERE id = $1 AND status <> 'closed' FOR UPDATE SKIP LOCKED", [id]);
      if (!locked.rows[0]) return null;
      // Re-check under the lock: the unit may have answered while we were queueing.
      const as = (await db.query(
        `SELECT * FROM assignments WHERE incident_id = $1 AND police_state = 'notified' AND NOT police_escalated
           AND police_assigned_at < now() - make_interval(secs => $2::int) FOR UPDATE`, [id, timeoutSecs])).rows[0];
      if (!as) return null;

      const silent = (await db.query('SELECT name FROM police_units WHERE id = $1', [as.police_unit_id])).rows[0];
      const declined = [...as.declined_police_unit_ids, as.police_unit_id];
      const next = await nearestPoliceUnit(db, id, declined);
      const waited = `${silent ? silent.name : 'The alerted unit'} did not respond within ${config.policeAckTimeoutMin} min`;

      if (next) {
        await db.query(
          `UPDATE assignments SET police_unit_id = $2, police_state = 'notified', declined_police_unit_ids = $3,
                  police_assigned_at = now(), police_escalated = FALSE WHERE incident_id = $1`, [id, next.id, declined]);
        await setStatus(db, id, null, { actor: system, event: 'police_escalated', note: `${waited}; alerted ${next.name}` });
        return { event: 'police_escalated', silentUnitId: as.police_unit_id, nextId: next.id };
      }
      await db.query('UPDATE assignments SET police_escalated = TRUE WHERE incident_id = $1', [id]);
      await setStatus(db, id, null, { actor: system, event: 'police_unresponsive', note: `${waited}; no other unit is available. Phone the station.` });
      return { event: 'police_unresponsive', silentUnitId: null, nextId: null };
    });
    if (!result) continue;

    escalated += 1;
    const row = await getIncidentRow(pool, id);
    notify.fanout(row, result.event);
    if (result.silentUnitId) notify.tellResource('police', result.silentUnitId, 'incident:unassigned', { incident_id: id });
    if (result.nextId) {
      await notify.pushToResource('police', result.nextId, {
        title: 'Road accident reported near you', body: pushText(row), data: { type: 'incident_new', incident_id: id },
      });
    }
  }
  return escalated;
}

/**
 * Nothing used to warn dispatch when an incident had no ambulance. If an open incident still has none
 * AMBULANCE_ALERT_MIN minutes after it was reported, record that once in the timeline and tell the dispatchers,
 * who can assign one or close the incident. The alert re-arms when an ambulance is assigned (and later released).
 * Returns the number of incidents it raised an alert for.
 */
async function alertUnassignedAmbulances() {
  const secs = Math.max(1, Math.round(config.ambulanceAlertMin * 60));
  const { rows: due } = await query(
    `SELECT i.id FROM incidents i LEFT JOIN assignments a ON a.incident_id = i.id
     WHERE i.status NOT IN ('admitted', 'closed') AND i.ambulance_alert_at IS NULL AND a.ambulance_id IS NULL
       AND i.created_at < now() - make_interval(secs => $1::int)`, [secs]);

  let alerted = 0;
  for (const { id } of due) {
    const system = { actor_user_id: null, actor_role: 'system' };
    const done = await withTransaction(async (db) => {
      // Re-check under the lock: a dispatcher may have assigned one while we were queueing.
      const still = await db.query(
        `SELECT 1 FROM incidents i LEFT JOIN assignments a ON a.incident_id = i.id
         WHERE i.id = $1 AND i.status NOT IN ('admitted', 'closed') AND i.ambulance_alert_at IS NULL AND a.ambulance_id IS NULL
         FOR UPDATE OF i SKIP LOCKED`, [id]);
      if (!still.rows[0]) return false;
      await db.query('UPDATE incidents SET ambulance_alert_at = now() WHERE id = $1', [id]);
      await setStatus(db, id, null, {
        actor: system, event: 'ambulance_unassigned_alert',
        note: `No ambulance assigned ${config.ambulanceAlertMin} min after the report`,
      });
      return true;
    });
    if (!done) continue;
    alerted += 1;
    notify.fanout(await getIncidentRow(pool, id), 'ambulance_unassigned_alert');
  }
  return alerted;
}

// ---------------------------------------------------------------------------
// Photo attachment
// ---------------------------------------------------------------------------
// UC2. The photo is part of the incident, so attaching it is recorded in the timeline like every other
// change (NFR10). Going through mutate() also locks the row, so two simultaneous uploads cannot both
// pass the "no photo yet" check. The reporter is usually anonymous, so the actor is 'citizen'.
const attachPhoto = (id, filePath) => mutate(id, async (db) => {
  const { rows } = await db.query('SELECT photo_path FROM incidents WHERE id = $1', [id]);
  if (rows[0].photo_path) throw conflict('A photo is already attached', 'PHOTO_EXISTS');
  await db.query('UPDATE incidents SET photo_path = $2 WHERE id = $1', [id, filePath]);
  await setStatus(db, id, null, { actor: actorOf(null), event: 'photo_attached' });
  return { event: 'photo_attached' };
});

async function getPhotoPath(id, user) {
  const row = await getIncidentRow(pool, id);
  if (!row) throw notFound('Incident not found');
  if (!canSee(user, row)) throw forbidden('This incident is not assigned to you');
  const { rows } = await query('SELECT photo_path FROM incidents WHERE id = $1', [id]);
  if (!rows[0].photo_path) throw notFound('No photo attached');
  return rows[0].photo_path;
}

module.exports = {
  STATUS_ORDER, SEVERITY_ORDER, INCIDENT_SELECT,
  createIncident, getIncidentForUser, listIncidents, getTimeline, getRecommendations, getIncidentRow,
  policeAccept, policeDecline, assignPolice, policeOnScene, sceneUpdate, policeClear, recordCaseReference,
  assignAmbulance, assignExtraAmbulance, releaseExtraAmbulance, assignExtraHospital, assignHospital, ambulanceStatus, recordVitals, getVitals,
  listNotes, addNote, setNoteDone, handover,
  hospitalAcknowledge, hospitalReserveBay, hospitalDivert, hospitalAdmit, closeIncident,
  escalateUnresponsivePolice, alertUnassignedAmbulances,
  attachPhoto, getPhotoPath,
};
