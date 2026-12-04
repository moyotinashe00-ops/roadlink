<picture>
  <source media="(prefers-color-scheme: dark)" srcset="brand/roadlink-lockup-dark.svg">
  <img src="brand/roadlink-lockup-light.svg" alt="RoadLink" height="48">
</picture>

# RoadLink ZW

Emergency road-accident reporting and dispatch for Zimbabwe. A citizen reports a crash, the nearest police unit is
alerted immediately, a dispatcher sends an ambulance and a hospital, and every party sees the same live status.
The apps never talk to each other directly: they all go through one API.

| Folder | What it is | Stack |
|---|---|---|
| [`roadlink-core`](roadlink-core) | The backend API: incidents, dispatch, real-time updates, USSD and SMS reports, push, analytics | Node.js, Express 5, PostgreSQL + PostGIS, Socket.IO |
| [`roadlink_reporter`](roadlink_reporter) | Citizen app: SOS button, report, live status | Flutter |
| [`roadlink_field_apps`](roadlink_field_apps) | Police and ambulance crew apps (shared package) | Flutter |
| [`roadlink-dispatch`](roadlink-dispatch) | Control-room console: live map, incident list, send ambulance and hospital, phoned-in reports | React + Vite + Leaflet |
| [`roadlink-hospital`](roadlink-hospital) | Hospital emergency-department board | React + Vite |

## Quick start

You need Node 20+, PostgreSQL 15+ with PostGIS, and (for the mobile apps) the Flutter SDK.

```bash
# 1. Backend
cd roadlink-core
cp .env.example .env              # then edit DATABASE_URL and JWT_SECRET
npm install
npm run db:seed                   # creates the schema and demo accounts (development only)
npm start                         # http://localhost:3000

# 2. Hospital dashboard (second terminal)
cd roadlink-hospital
npm install
npm run dev                       # http://localhost:5173, sign in as hospital1@roadlink.zw

# 2b. Dispatcher console (third terminal)
cd roadlink-dispatch
npm install
npm run dev                       # http://localhost:5176, sign in as dispatcher@roadlink.zw

# 3. Mobile apps (point them at your machine)
cd roadlink_reporter
flutter pub get
flutter run --dart-define=ROADLINK_API=http://10.0.2.2:3000   # Android emulator
```

Demo accounts use the `SEED_PASSWORD` from `.env`. See each folder's README for details.

## Run the Flutter apps in a browser

Each app can run in Chrome with `flutter run -d chrome`. The backend must be running first (see Quick start). Give each
app its own port, because the Docker setup only allows browser requests from ports 5173-5177 and 5180-5182:

```powershell
# Citizen app (Reporter)
cd roadlink_reporter
flutter pub get
flutter run -d chrome --web-port 5180

# Police app
cd roadlink_field_apps\apps\roadlink_police
flutter pub get
flutter run -d chrome --web-port 5181

# Ambulance app
cd roadlink_field_apps\apps\roadlink_ambulance
flutter pub get
flutter run -d chrome --web-port 5182
```

In a browser the apps talk to `http://localhost:3000` by default. To use another server, add
`--dart-define=ROADLINK_API=http://host:3000`. Demo logins for the Police and Ambulance apps are
`police1@roadlink.zw` and `ambulance1@roadlink.zw` (password from `SEED_PASSWORD`).

Things that behave differently in a browser:
- Chrome asks for **location permission**; allow it, or the report screen keeps waiting for GPS. It only works on
  `localhost` or HTTPS.
- **Photos** open a file picker instead of the camera on a computer.
- The "call dispatch" button does nothing on a computer that has no phone app.
- Push notifications are not used in the browser. Live updates still arrive through the socket connection.

## Checks

```bash
cd roadlink-core     && npm run lint && npm test     # 145 integration tests on a real PostGIS database
cd roadlink-hospital && npm run lint && npm test && npm run build
cd roadlink-dispatch && npm run lint && npm test && npm run build
cd roadlink_reporter && flutter analyze && flutter test
./scripts/ci-contract.sh                             # needs PostgreSQL + PostGIS; starts a real Core and checks
                                                     # the hospital portal, dispatch console and Dart apps against it
```

All of this runs automatically on every push to `main` and every pull request (`.github/workflows/ci.yml`). The
contract script gives each check its own freshly seeded database, because the checks create incidents and take
ambulances.

## How dispatch behaves

- Simultaneous reports of one crash are merged into a single incident, and one police unit is alerted.
- If the alerted police unit does not answer within `POLICE_ACK_TIMEOUT_MIN`, the next nearest unit is alerted;
  dispatch is warned when nobody is left.
- Auto-dispatch prefers ambulances with a recent GPS position. A position older than `STALE_LOCATION_MIN` is only
  used when nothing fresher is free.
- An ambulance that is on scene or carrying a patient cannot be reassigned by accident.
- A big crash can get several ambulances: the dispatcher adds crews one by one, and each crew's app shows its own job.
- Dispatch is warned when an open incident still has no ambulance `AMBULANCE_ALERT_MIN` after the report.
- A hospital can hold a trauma bay for an incoming patient, or turn the patient away with a reason; dispatch sees both.
- With `ROUTING_URL` set, ETAs are road driving times (OSRM); otherwise they are a straight-line estimate, labelled "est.".
- Citizens without data can report by USSD or SMS; the Reporter app saves reports made without signal and sends them
  when the network returns.
- The admin summary shows median and 90th-percentile response times, ETA accuracy and a CSV export; the map can show
  accident black spots from the last 90 days.
- Extra crews can take their patients to different hospitals, and each hospital sees and handles only its own patient.
- Reporters who gave a phone number get a text when an ambulance is on its way and when the incident closes.
- Dispatchers keep private notes, hand over the shift from one screen, print an incident report, and see when a
  colleague has the same incident open. An administrator switches the server between live and training from **Admin > Server mode**; practice incidents are
  tagged everywhere, alert nobody and stay out of the live figures.

## Deployment

The training server runs on Railway (Amsterdam): the API at https://roadlink-core-production.up.railway.app, the
dispatch console at https://roadlink-dispatch-production.up.railway.app and the hospital portal at
https://roadlink-hospital-production.up.railway.app. The **Android APKs** workflow builds the phone apps against it.
`render.yaml` still describes an equivalent Render setup. How each is set up, the limits and the checklist for going
live are in [`docs/DEPLOY.md`](docs/DEPLOY.md).

## Evaluation

- `cd roadlink-core && npm run trial:latency` measures report, alert and assignment latency (p50, p90, worst) on a
  running server; results from a local run are in [`docs/evaluation/`](docs/evaluation/).
- [`docs/usability-test.md`](docs/usability-test.md) is a ready-to-run usability test (tasks, script and the System
  Usability Scale) for dispatchers, crews and hospital staff.

Full API reference: [`roadlink-core/docs/API.md`](roadlink-core/docs/API.md). Read the
"Known limitations" section of [`roadlink-core/README.md`](roadlink-core/README.md) before relying on this in production.

## Look and feel

Vantage, from the Hallmark design skill: a quiet instrument look. Geologica at light weights, hairline frames marked
at their corners, rounded controls, large light figures for minutes, ETAs and free beds, and one lime signal for what
needs action. Amber is kept for warnings (offline, overdue, training) and triage colours appear only as small squares
beside the severity word. Every app has a light and a dark colourway and an **Auto / Light / Dark** switch: Auto
follows the computer or phone, a choice is remembered on that device. Both web apps bundle their font and keep every
colour and size in `src/tokens.css`; the phone apps keep theirs in `RoadLinkPalette` and `RoadLinkFonts`
(`roadlink_shared/lib/src/theme.dart`, mirrored in `roadlink_reporter/lib/theme/app_theme.dart`).

Each part has its own mark (see [`brand/`](brand/)): a rounded tile, a route line bending into a station, and a glyph
for the part. They are the app icons, favicons and in-app logos. Each app's screenshots are in its `design/` folder.
