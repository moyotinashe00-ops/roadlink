<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../brand/core-lockup-dark.svg">
  <img src="../brand/core-lockup-light.svg" alt="RoadLink Core" height="48">
</picture>

# RoadLink Core

The backend for **RoadLink ZW**: the single API, real-time channel and dispatch logic that the six client
applications (Reporter, Police, Ambulance, Dispatch, Hospital, Admin) all talk to. Implements SRS §3, §4.7, §5 and §6.

**Stack:** Node.js + Express 5 · PostgreSQL + PostGIS · Socket.IO · JWT · Firebase Cloud Messaging · zod

```
Reporter app ─┐                         ┌─ PostgreSQL + PostGIS
USSD gateway ─┤                         │   (nearest-resource queries)
Police app ───┤   REST + Socket.IO      │
Ambulance app ┼──► RoadLink Core ───────┼─ Firebase Cloud Messaging (push)
Dispatch web ─┤   (this repo)           │   (the administrator console is part of the
Hospital web ─┘                         └─ uploads/ (photos)    dispatch web app, behind an admin login)
```

Clients never talk to each other; every interaction goes through this service, which is what lets the five apps
be built and deployed independently.

## Quick start

**Option A: Docker**
```bash
docker compose up --build
docker compose exec api node db/migrate.js --seed   # demo hospitals, ambulances, police, accounts
curl localhost:3000/health
```

The database is published on host port **5433** (not 5432), so it does not clash with a PostgreSQL already installed on
your machine. Stop any locally running `npm start` first: it uses the same port 3000 as the container. Docker uses its own
database, so the `.env` `DATABASE_URL` is not used. `docker compose down` keeps your data; `docker compose down -v` wipes it.

**Option B: local**
```bash
# needs PostgreSQL 14+ with the PostGIS extension available
createdb roadlink
cp .env.example .env            # then set JWT_SECRET etc.
npm install
npm run db:seed                 # applies db/schema.sql (idempotent) + demo data
npm run dev
```

Demo logins (password = `SEED_PASSWORD`, default `ChangeMe123!`): `admin@`, `dispatcher@`, `police1@`, `police2@`,
`ambulance1@`, `ambulance2@`, `hospital1@`, `hospital2@` `roadlink.zw`. **Development only**: seeding is refused when
`NODE_ENV=production`.

## Connecting the Flutter Reporter app

The Reporter talks to Core directly; there is no mock mode. Give it the Core host root (without `/api/v1`) at build time:

```bash
cd ../roadlink_reporter
flutter run --dart-define=ROADLINK_API=http://10.0.2.2:3000        # Android emulator -> host machine
flutter run --dart-define=ROADLINK_API=http://192.168.1.20:3000    # physical device -> host LAN address
```

The response field names and the status strings (`policeNotified`, `ambulanceEnRoute`, …) match what the
app's `Incident.fromJson` / `IncidentStatus` parse. Debug and profile Android builds allow plain `http`;
release builds do not, so use HTTPS in any real deployment. The app also uploads the optional photo
(`POST /incidents/:id/photo`) after the report is created.

## Hosting

The training server runs this service on Railway (Amsterdam), built from this folder's `Dockerfile` with the start
command `npm run start:training`; `render.yaml` describes the same setup on Render. See
[docs/DEPLOY.md](../docs/DEPLOY.md). Two details matter if you change either:

- Render runs `dockerCommand` without a shell, so `a && b` there fails (exit 127). Chain commands in an npm script
  instead, as `start:training` does; Railway's start command is set the same way.
- `/health` is for the host's health check. The web apps ask `/api/v1/status` instead, because browser ad and
  privacy blockers often block any address containing "/health".

## Tests

```bash
npm test     # 103 integration tests against a REAL PostgreSQL + PostGIS database
```
Tests run against `TEST_DATABASE_URL` (default `postgres://postgres:postgres@localhost:5432/roadlink_test`) and
**truncate every table**, so the harness refuses to start unless the database name ends in `_test`. They cover the full
report → admission lifecycle, role isolation, real-time delivery, ambulance-claim races, duplicate merging, USSD, photo
upload hardening, validation, admin management and patient vitals.

## Project layout

```
db/schema.sql        entities from SRS §5 (idempotent)      db/seed.js      demo data (Harare)
src/app.js           Express app + routes                   src/server.js   HTTP + Socket.IO bootstrap
src/routes/          auth · incidents · resources · admin · ussd
src/services/        incidentService (workflow rules) · dispatchService (PostGIS ranking)
                     notifications (sockets + FCM) · views (public vs staff) · geo (ETA)
src/realtime/        Socket.IO auth and rooms
tests/               integration suites                      docs/API.md     endpoint + event reference
```

## Design decisions worth knowing

- **One transaction per state change, notifications after commit.** Every workflow step locks the incident row,
  writes the change and the audit-trail row together, and only then notifies. Clients never hear about a change that
  was rolled back.
- **Ambulances are claimed atomically** (`UPDATE … WHERE is_available`, plus `FOR UPDATE SKIP LOCKED` for auto-pick),
  so two dispatchers cannot send the same vehicle to two crashes. Covered by a concurrency test.
- **Status only moves forward.** Police, ambulance and hospital progress in parallel; a late lower-ranked event goes in
  the audit trail without making the citizen's view regress.
- **Duplicate reports are merged**, not double-dispatched: a new report within 150 m of an open incident with
  activity in the last 30 minutes raises `report_count`, takes the worse severity and higher victim count, and notifies dispatch. Creation is serialised, so simultaneous reports of one crash cannot slip through as separate incidents.
- **Citizens need no account** (SRS CIT-01), so abuse is handled by per-IP rate limiting, strict validation, an
  optional Zimbabwe geofence (`GEOFENCE_ZW`), and duplicate merging. Their incident id is an unguessable UUID that
  unlocks only a minimal public view; reporter phone numbers go to dispatch only.
- **Channel redundancy instead of offline sync**, per the revised SRS: app → USSD → voice call all create the same
  incident record.
- **Police are a first-class actor:** the nearest available unit is alerted at creation; they can accept, decline
  (auto-reassign to the next-nearest), update scene facts and record the case number. If the alerted unit stays silent for `POLICE_ACK_TIMEOUT_MIN`, the next-nearest unit is alerted
  automatically, and dispatch is warned (`police_unresponsive`) when nobody is left.

- **Patient vitals are clinical data, so they are scoped tightly.** The assigned ambulance crew records pulse, blood
  pressure, oxygen saturation and consciousness (AVPU scale) with `POST /incidents/:id/ambulance/vitals`; any value may
  be left out, but at least one is required and blood pressure needs both numbers. Every reading is kept
  (`patient_vitals`), and the newest travels with the incident as `latest_vitals` to the dispatcher, the admin, the
  recording crew and the receiving hospital only. Police and citizens never get the field, in REST or on the socket,
  and the timeline records *that* vitals were taken but never the values, because police can read the timeline.
  `GET /incidents/:id/vitals` returns the full history to the same audience.
- **Push tokens belong to one account at a time.** `PUT /auth/fcm-token` takes the token away from any other account that
  held it (a shared phone), and `DELETE /auth/fcm-token` clears it on sign-out.

- **Every change to an incident is in the timeline (NFR10), and a test enforces it.** `tests/audit-trail.test.js` walks one
  incident through every state-changing endpoint and fails if any call changes it without adding a timeline entry. It
  exists because attaching a photo used to change an incident silently. Photos now go through `mutate()` like every
  other change, which also locks the row so two simultaneous uploads cannot both succeed.

- **Several ambulances per incident.** The first crew is the lead (`assignments`); `POST /incidents/:id/ambulances` sends
  more (up to `MAX_EXTRA_AMBULANCES`), each stored in `incident_extra_ambulances` with its own state and ETA.
  An extra crew sees the job as its own (`assignment.ambulance` is itself, `role: "additional"`, with the lead crew in
  `assignment.lead_ambulance`), can update its status and record vitals, and is freed on stand-down
  (`DELETE /incidents/:id/ambulances/:ambulanceId`) or when the incident closes.
- **Hospital handover.** A hospital can hold a trauma bay as it acknowledges (`{ "reserve_bay": true }`) or later
  (`POST /incidents/:id/hospital/reserve-bay`): one bay comes off its free count at once and goes back if the patient
  never arrives (incident closed without admission, or the patient sent elsewhere). A hospital that cannot take the
  patient turns them away with a reason (`POST /incidents/:id/hospital/divert`); dispatch and the crew are told
  straight away and the dispatcher picks another hospital.
- **Road-routing ETAs (optional).** Set `ROUTING_URL` to an OSRM server and every ETA (recommendations, assignments)
  becomes a driving time on real roads, multiplied by `ROUTING_TRAFFIC_FACTOR`. Each ETA says where it came from
  (`eta_source: "road" | "estimate"`). If the router is slow (`ROUTING_TIMEOUT_MS`) or down, the straight-line estimate
  is used, so dispatch never waits on it.
- **Rate limits live in PostgreSQL** (`rate_limit_hits`, set `RATE_LIMIT_STORE=memory` to switch back). They survive
  restarts and are shared by every server process. If the database cannot be reached, requests are let through.
- **SMS reporting.** `POST /sms?key=SMS_SECRET` accepts Africa's Talking inbound SMS. The text is read loosely
  ("ACCIDENT Mbare 3 bleeding"): a known area name, the first number as the number hurt, and words such as "dead" or
  "unconscious" for severity. Replies go back by SMS when `AT_USERNAME`/`AT_API_KEY` are set.
- **Analytics** (`/analytics`, dispatchers and administrators): response times per stage with median and 90th
  percentile, how accurate the ambulance ETAs were, a CSV export of every incident, and accident black spots
  (incidents clustered within `radius_m`, false alarms left out).

## Known limitations (read before relying on this)

- **ETA without routing is an estimate**: straight-line distance × 1.4 at `ETA_AVG_SPEED_KMH`. Set `ROUTING_URL` for road
  times. The public OSRM demo server is for testing only; run your own OSRM with the Zimbabwe extract for real use.
  OSRM does not know live traffic, hence `ROUTING_TRAFFIC_FACTOR`.
- **USSD and SMS locations are approximate** (an area from `known_areas`); dispatch must call back to confirm. Add a
  fuller area list, or operator cell-ID location, for production. The SMS gateway and its replies were tested against a
  stand-in, not a live Africa's Talking account.
- **FCM push is untested against real Firebase.** Without `FIREBASE_SERVICE_ACCOUNT_JSON` pushes are logged
  (dry-run), which is what the tests exercise. Verify with a real device token before relying on it.
- **Docker files were not built here** (no Docker in the dev sandbox); the schema, API and tests were run against real
  PostgreSQL 16 + PostGIS 3.4.
- **Rate limits depend on `TRUST_PROXY`.** Behind a reverse proxy set `TRUST_PROXY=1`, otherwise every citizen appears to come
  from the proxy's address and shares one limit. Anonymous reports are capped at `REPORT_RATE_LIMIT_PER_MIN` per address
  (default 60) because many phones can share one mobile-network address.
- **One hospital per crew, not per patient.** Each extra crew can be sent to its own hospital, but a crew carrying two
  patients to two hospitals is not modelled; that would need a patients table.
- **Single-instance assumptions:** photos go to local disk, Socket.IO rooms are per-process, and the "also open on
  another dispatcher's screen" list is kept in the server's memory. Scaling out needs `@socket.io/redis-adapter` (which
  would also carry the presence list) and object storage (S3) for photos. Rate limits are already shared through
  PostgreSQL.
- **Socket auth is checked at connect.** A deactivated user's *HTTP* access stops immediately, but an already-open
  socket stays until it reconnects or its token expires (a timer disconnects it at expiry).
- **Seed coordinates are approximate** demo data; verify real hospital/station locations before any live use.
- **Not load-tested.** `npm run trial:latency` measures single-request latency (see `docs/evaluation/` at the repository
  root), not behaviour under many simultaneous users.
