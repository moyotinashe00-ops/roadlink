-- RoadLink Core — database schema (PostgreSQL 14+ with PostGIS 3)
-- Implements the entity model from SRS section 5. Idempotent: safe to re-run.

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pgcrypto; -- gen_random_uuid()

DO $$ BEGIN
  CREATE TYPE user_role AS ENUM ('dispatcher', 'police', 'ambulance', 'hospital', 'admin');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ---------------------------------------------------------------------------
-- Resources
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS hospitals (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name             TEXT NOT NULL,
  location         GEOGRAPHY(Point, 4326) NOT NULL,
  contact_number   TEXT,
  trauma_bays_total INT NOT NULL DEFAULT 0 CHECK (trauma_bays_total >= 0),
  trauma_bays_free  INT NOT NULL DEFAULT 0 CHECK (trauma_bays_free >= 0),
  capacity_updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  is_active        BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE INDEX IF NOT EXISTS hospitals_location_gix ON hospitals USING GIST (location);

CREATE TABLE IF NOT EXISTS police_units (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name             TEXT NOT NULL,
  station          TEXT,
  coverage_area    TEXT,
  location         GEOGRAPHY(Point, 4326),          -- last known position
  location_updated_at TIMESTAMPTZ,
  is_available     BOOLEAN NOT NULL DEFAULT TRUE,
  is_active        BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE INDEX IF NOT EXISTS police_units_location_gix ON police_units USING GIST (location);

CREATE TABLE IF NOT EXISTS ambulances (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  plate_number     TEXT NOT NULL UNIQUE,
  provider         TEXT,
  location         GEOGRAPHY(Point, 4326),
  location_updated_at TIMESTAMPTZ,
  is_available     BOOLEAN NOT NULL DEFAULT TRUE,
  is_active        BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE INDEX IF NOT EXISTS ambulances_location_gix ON ambulances USING GIST (location);

-- ---------------------------------------------------------------------------
-- Users (staff only — citizens report without an account, SRS CIT-01)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name           TEXT NOT NULL,
  phone          TEXT UNIQUE,
  email          TEXT UNIQUE,
  password_hash  TEXT NOT NULL,
  role           user_role NOT NULL,
  hospital_id    UUID REFERENCES hospitals(id),
  police_unit_id UUID REFERENCES police_units(id),
  ambulance_id   UUID REFERENCES ambulances(id),
  fcm_token      TEXT,
  is_active      BOOLEAN NOT NULL DEFAULT TRUE,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT users_login_identifier CHECK (phone IS NOT NULL OR email IS NOT NULL),
  -- a staff account must be tied to the resource its role acts for
  CONSTRAINT users_role_binding CHECK (
    (role = 'hospital'  AND hospital_id    IS NOT NULL) OR
    (role = 'police'    AND police_unit_id IS NOT NULL) OR
    (role = 'ambulance' AND ambulance_id   IS NOT NULL) OR
    (role IN ('dispatcher', 'admin'))
  )
);

-- ---------------------------------------------------------------------------
-- Incidents
-- ---------------------------------------------------------------------------
CREATE SEQUENCE IF NOT EXISTS incident_ref_seq START 1;

-- Status strings are camelCase on purpose: they are the exact values the
-- Flutter app's IncidentStatus enum parses (see lib/models/incident.dart).
CREATE TABLE IF NOT EXISTS incidents (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_number    TEXT NOT NULL UNIQUE
                      DEFAULT ('RL-' || to_char(now(), 'YY') || lpad(nextval('incident_ref_seq')::text, 5, '0')),
  location            GEOGRAPHY(Point, 4326) NOT NULL,
  location_accuracy   TEXT NOT NULL DEFAULT 'gps' CHECK (location_accuracy IN ('gps', 'approximate')),
  location_label      TEXT,                          -- e.g. suburb name for USSD reports
  severity            TEXT NOT NULL CHECK (severity IN ('minor', 'serious', 'critical', 'fatal')),
  victim_count        INT  NOT NULL DEFAULT 1 CHECK (victim_count BETWEEN 0 AND 500),
  verified_victim_count INT CHECK (verified_victim_count BETWEEN 0 AND 500),
  description         TEXT NOT NULL DEFAULT '',
  hazard_notes        TEXT,
  photo_path          TEXT,
  status              TEXT NOT NULL DEFAULT 'reported' CHECK (status IN (
                        'reported', 'policeNotified', 'policeOnScene', 'ambulanceAssigned',
                        'ambulanceEnRoute', 'ambulanceOnScene', 'transporting',
                        'hospitalNotified', 'admitted', 'closed')),
  source              TEXT NOT NULL DEFAULT 'app' CHECK (source IN ('app', 'ussd', 'voice')),
  reporter_phone      TEXT,
  report_count        INT NOT NULL DEFAULT 1,        -- >1 when duplicate reports were merged
  created_by          UUID REFERENCES users(id),     -- set when a dispatcher enters a phoned-in report
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  closed_at           TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS incidents_location_gix ON incidents USING GIST (location);
CREATE INDEX IF NOT EXISTS incidents_status_idx   ON incidents (status);
CREATE INDEX IF NOT EXISTS incidents_created_idx  ON incidents (created_at DESC);

-- One assignment row per incident, linking the police unit, ambulance and hospital.
CREATE TABLE IF NOT EXISTS assignments (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  incident_id          UUID NOT NULL UNIQUE REFERENCES incidents(id) ON DELETE CASCADE,
  police_unit_id       UUID REFERENCES police_units(id),
  police_state         TEXT CHECK (police_state IN ('notified', 'accepted', 'onScene', 'cleared')),
  declined_police_unit_ids UUID[] NOT NULL DEFAULT '{}',
  ambulance_id         UUID REFERENCES ambulances(id),
  ambulance_state      TEXT CHECK (ambulance_state IN ('assigned', 'enRoute', 'onScene', 'transporting', 'arrived')),
  ambulance_eta_minutes INT,
  hospital_id          UUID REFERENCES hospitals(id),
  hospital_eta_minutes INT,
  hospital_state       TEXT CHECK (hospital_state IN ('notified', 'acknowledged', 'admitted')),
  police_assigned_at   TIMESTAMPTZ,
  police_escalated     BOOLEAN NOT NULL DEFAULT FALSE,  -- dispatch already told that no unit answered
  ambulance_assigned_at TIMESTAMPTZ,
  hospital_assigned_at TIMESTAMPTZ
);
-- Databases created before escalation existed:
ALTER TABLE assignments ADD COLUMN IF NOT EXISTS police_escalated BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS case_references (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  incident_id      UUID NOT NULL UNIQUE REFERENCES incidents(id) ON DELETE CASCADE,
  reference_number TEXT NOT NULL,
  recorded_by      UUID REFERENCES users(id),
  recorded_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Audit trail (SRS COR-05): every state change, who made it, and when.
CREATE TABLE IF NOT EXISTS status_updates (
  id            BIGSERIAL PRIMARY KEY,
  incident_id   UUID NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  actor_user_id UUID REFERENCES users(id),
  actor_role    TEXT NOT NULL,                       -- a user role, or 'citizen' / 'ussd' / 'system'
  event         TEXT NOT NULL,                       -- e.g. 'incident_created', 'ambulance_assigned'
  old_status    TEXT,
  new_status    TEXT NOT NULL,
  note          TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS status_updates_incident_idx ON status_updates (incident_id, created_at);

-- Reported vs confirmed severity. `severity` is the working value staff act on. `reported_severity` keeps what the
-- citizens said (the worst of all merged reports) so a police correction never erases it. `severity_confirmed` is set
-- when an officer verifies the severity at the scene; after that, later merged reports no longer change it.
-- `ambulance_alert_at` is set once when no ambulance has been assigned after AMBULANCE_ALERT_MIN minutes.
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS reported_severity TEXT
  CHECK (reported_severity IN ('minor', 'serious', 'critical', 'fatal'));
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS severity_confirmed BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS ambulance_alert_at TIMESTAMPTZ;
UPDATE incidents SET reported_severity = severity WHERE reported_severity IS NULL;

-- Patient vitals entered by the ambulance crew (UC9 / FR9). Every reading is kept; the latest one is
-- what the receiving hospital and the dispatcher see. A reading may be partial (a vital that could not
-- be measured is left NULL) but must contain at least one value. Consciousness uses the AVPU scale.
CREATE TABLE IF NOT EXISTS patient_vitals (
  id            BIGSERIAL PRIMARY KEY,
  incident_id   UUID NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  ambulance_id  UUID REFERENCES ambulances(id),
  recorded_by   UUID REFERENCES users(id),
  pulse_bpm     INT CHECK (pulse_bpm BETWEEN 0 AND 300),
  systolic_bp   INT CHECK (systolic_bp BETWEEN 0 AND 300),
  diastolic_bp  INT CHECK (diastolic_bp BETWEEN 0 AND 200),
  spo2_percent  INT CHECK (spo2_percent BETWEEN 0 AND 100),
  consciousness TEXT CHECK (consciousness IN ('alert', 'voice', 'pain', 'unresponsive')),
  recorded_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT patient_vitals_not_empty CHECK (pulse_bpm IS NOT NULL OR systolic_bp IS NOT NULL
                                             OR spo2_percent IS NOT NULL OR consciousness IS NOT NULL),
  CONSTRAINT patient_vitals_bp_pair CHECK ((systolic_bp IS NULL) = (diastolic_bp IS NULL))
);
CREATE INDEX IF NOT EXISTS patient_vitals_incident_idx ON patient_vitals (incident_id, recorded_at DESC, id DESC);

-- Known areas used to place USSD reports, which carry no GPS (see routes/ussd.js).
CREATE TABLE IF NOT EXISTS known_areas (
  id        SERIAL PRIMARY KEY,
  name      TEXT NOT NULL UNIQUE,
  location  GEOGRAPHY(Point, 4326) NOT NULL,
  sort_order INT NOT NULL DEFAULT 0
);

-- ---------------------------------------------------------------------------
-- Upgrades (December 2026)
-- ---------------------------------------------------------------------------

-- More than one ambulance per incident. The ambulance in `assignments` stays the lead crew (it carries the hospital
-- handover); every extra crew the dispatcher sends gets a row here and moves through the same states on its own.
-- `released_at` is set when the dispatcher stands a crew down or the incident closes; a released row is history only.
CREATE TABLE IF NOT EXISTS incident_extra_ambulances (
  id            BIGSERIAL PRIMARY KEY,
  incident_id   UUID NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  ambulance_id  UUID NOT NULL REFERENCES ambulances(id),
  state         TEXT NOT NULL DEFAULT 'assigned' CHECK (state IN ('assigned', 'enRoute', 'onScene', 'transporting', 'arrived')),
  eta_minutes   INT,
  eta_source    TEXT NOT NULL DEFAULT 'estimate' CHECK (eta_source IN ('road', 'estimate')),
  assigned_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  released_at   TIMESTAMPTZ
);
-- An ambulance can be on at most one active extra assignment, and only once per incident.
CREATE UNIQUE INDEX IF NOT EXISTS extra_amb_active_uix ON incident_extra_ambulances (ambulance_id) WHERE released_at IS NULL;
CREATE INDEX IF NOT EXISTS extra_amb_incident_idx ON incident_extra_ambulances (incident_id) WHERE released_at IS NULL;

-- Where each stored ETA came from: a road-routing service ('road') or the built-in straight-line estimate.
ALTER TABLE assignments ADD COLUMN IF NOT EXISTS ambulance_eta_source TEXT NOT NULL DEFAULT 'estimate';
ALTER TABLE assignments ADD COLUMN IF NOT EXISTS hospital_eta_source TEXT NOT NULL DEFAULT 'estimate';

-- Hospital handover. A hospital can hold a trauma bay for an incoming patient (taken off its free count at once and
-- given back if the patient never arrives), or turn the patient away when it cannot take them ('diverted'), which
-- tells dispatch to pick another hospital.
ALTER TABLE assignments ADD COLUMN IF NOT EXISTS bay_reserved BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE assignments ADD COLUMN IF NOT EXISTS hospital_note TEXT;
ALTER TABLE assignments DROP CONSTRAINT IF EXISTS assignments_hospital_state_check;
ALTER TABLE assignments ADD CONSTRAINT assignments_hospital_state_check
  CHECK (hospital_state IN ('notified', 'acknowledged', 'admitted', 'diverted'));

-- Rate-limit counters kept in the database, so limits hold across restarts and across several server processes.
CREATE UNLOGGED TABLE IF NOT EXISTS rate_limit_hits (
  key        TEXT PRIMARY KEY,
  hits       INT NOT NULL,
  reset_at   TIMESTAMPTZ NOT NULL
);

-- Reports that arrive by SMS.
ALTER TABLE incidents DROP CONSTRAINT IF EXISTS incidents_source_check;
ALTER TABLE incidents ADD CONSTRAINT incidents_source_check CHECK (source IN ('app', 'ussd', 'voice', 'sms'));

-- ---------------------------------------------------------------------------
-- Round 3 (December 2026)
-- ---------------------------------------------------------------------------

-- Dispatcher notes on an incident. A note marked `follow_up` is a promise ("call the caller back", "chase the
-- tow truck") that stays on the shift handover list until someone ticks it off. Notes are for the dispatch desk
-- only: the timeline records that a note was added, never its text (police and hospitals can read the timeline).
CREATE TABLE IF NOT EXISTS incident_notes (
  id          BIGSERIAL PRIMARY KEY,
  incident_id UUID NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  author_id   UUID REFERENCES users(id),
  body        TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 500),
  follow_up   BOOLEAN NOT NULL DEFAULT FALSE,
  done_at     TIMESTAMPTZ,
  done_by     UUID REFERENCES users(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS incident_notes_incident_idx ON incident_notes (incident_id, created_at);
CREATE INDEX IF NOT EXISTS incident_notes_open_idx ON incident_notes (incident_id) WHERE follow_up AND done_at IS NULL;

-- Each additional ambulance can take its patient to its own hospital (one crash, several patients, several
-- emergency departments). Same states and bay handling as the lead hospital in `assignments`.
ALTER TABLE incident_extra_ambulances ADD COLUMN IF NOT EXISTS hospital_id UUID REFERENCES hospitals(id);
ALTER TABLE incident_extra_ambulances ADD COLUMN IF NOT EXISTS hospital_state TEXT
  CHECK (hospital_state IN ('notified', 'acknowledged', 'admitted', 'diverted'));
ALTER TABLE incident_extra_ambulances ADD COLUMN IF NOT EXISTS hospital_eta_minutes INT;
ALTER TABLE incident_extra_ambulances ADD COLUMN IF NOT EXISTS hospital_assigned_at TIMESTAMPTZ;
ALTER TABLE incident_extra_ambulances ADD COLUMN IF NOT EXISTS bay_reserved BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE incident_extra_ambulances ADD COLUMN IF NOT EXISTS hospital_note TEXT;
CREATE INDEX IF NOT EXISTS extra_amb_hospital_idx ON incident_extra_ambulances (hospital_id) WHERE released_at IS NULL;

-- Server-wide settings an administrator changes at run time. 'mode' is 'training' or 'live'; with no row, the
-- TRAINING_MODE environment variable decides (the value a new server starts in).
CREATE TABLE IF NOT EXISTS app_settings (
  key         TEXT PRIMARY KEY,
  value       TEXT NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by  UUID REFERENCES users(id) ON DELETE SET NULL
);
-- Incidents created while the server is in training mode are practice incidents: tagged on every screen, left out
-- of the live figures, and cleared in one step before going live.
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS is_practice BOOLEAN NOT NULL DEFAULT FALSE;
CREATE INDEX IF NOT EXISTS incidents_practice_idx ON incidents (is_practice) WHERE is_practice;
