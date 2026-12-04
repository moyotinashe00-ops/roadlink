# RoadLink Core — API reference

Base URL: `/api/v1` · JSON in, JSON out · Auth: `Authorization: Bearer <jwt>` (from `POST /auth/login`).

Errors always look like `{ "error": { "code": "AMBULANCE_UNAVAILABLE", "message": "..." } }`.
Clients should branch on `code`, not `message`.

## Roles

| Role | Used by | Sees |
|---|---|---|
| *(none)* | RoadLink Reporter (citizen) | Only the minimal public view of an incident they hold the id of |
| `police` | RoadLink Police | Incidents assigned to their unit |
| `ambulance` | RoadLink Ambulance | Incidents assigned to their vehicle |
| `hospital` | RoadLink Hospital | Incidents assigned to their hospital |
| `dispatcher` | RoadLink Dispatch | Everything (including reporter phone numbers) |
| `admin` | RoadLink Admin | Everything, plus management endpoints |

Reporter phone numbers are only ever returned to `dispatcher` / `admin`.

## Incident statuses

`reported → policeNotified → policeOnScene → ambulanceAssigned → ambulanceEnRoute → ambulanceOnScene → transporting → hospitalNotified → admitted → closed`

These camelCase strings are exactly what the Flutter app's `IncidentStatus` enum parses. Severity values: `minor | serious | critical | fatal`.

**The headline status only moves forward.** Police, ambulance and hospital work in parallel, so events can arrive "out of order" (e.g. hospital notified before police are on scene). A late, lower-ranked event is still written to the audit trail but never makes the citizen-visible status go backwards.

## Auth

| Method & path | Role | Notes |
|---|---|---|
| `POST /auth/login` | – | `{ identifier, password }` (email or phone) → `{ token, user }` |
| `GET /auth/me` | any staff | |
| `PUT /auth/fcm-token` | any staff | `{ token }` — register/clear the device push token |
| `POST /auth/change-password` | any staff | `{ current_password, new_password }` |

## Incidents

| Method & path | Role | Body / notes |
|---|---|---|
| `POST /incidents` | none, or dispatcher | `{ lat, lng, severity, victim_count?, description? }`. Dispatchers may add `reporter_phone`, `location_accuracy`, `location_label` (phoned-in reports). **201** = new incident, **200** with `merged: true` = merged into an existing nearby open incident (default 150 m / 30 min). Rate limited per IP for anonymous callers. |
| `GET /incidents?status=open\|all\|<status>&limit&offset` | staff | Scoped to the caller's role |
| `GET /incidents/:id` | none or staff | Anonymous → public view; staff → full view if assigned |
| `GET /incidents/:id/timeline` | staff | Full audit trail |
| `GET /incidents/:id/recommendations` | dispatcher, admin | `{ ambulances[], hospitals[], police[] }` ranked by distance; hospitals with no free trauma bays are ranked last |
| `POST /incidents/:id/photo` | none | multipart field `photo` (JPEG/PNG/WebP, ≤ 5 MB, content verified). One per incident |
| `GET /incidents/:id/photo` | assigned staff | |
| `GET /incidents/:id/report` | staff who can see the incident | A printable HTML report (print it, or save it as a PDF from the browser) for the police case file and for review: facts, assignments, timeline, crew vitals and dispatcher notes. Police get it without vitals and notes. Sent with a strict Content-Security-Policy and no scripts |

### Police
| Path | Notes |
|---|---|
| `POST /incidents/:id/police/accept` | |
| `POST /incidents/:id/police/decline` | `{ reason? }` → next-nearest unit is alerted automatically |
| `POST /incidents/:id/police/on-scene` | |
| `PATCH /incidents/:id/scene` | `{ verified_victim_count?, hazard_notes?, severity? }` |
| `POST /incidents/:id/police/clear` | frees the unit |
| `PUT /incidents/:id/case-reference` | `{ reference_number }` — allowed even after the incident is closed |

### Dispatcher
| Path | Notes |
|---|---|
| `POST /incidents/:id/police` | `{ police_unit_id? }`  alert a police unit by hand: omit the id for the nearest other unit. Refused with `409 POLICE_ON_JOB` once a unit has accepted or arrived, `409 ALREADY_ASSIGNED` for the unit already alerted, `409 NO_POLICE_AVAILABLE` when nobody can be found. The unit passed over is never offered the incident again by automatic escalation. Police recommendations are `{ id, name, is_available, distance_m, eta_minutes, location_stale }`, available units first |
| `POST /incidents/:id/ambulance` | `{ ambulance_id?, force? }` — omit `ambulance_id` to take the best available ambulance: recent GPS first, then nearest (a position older than `STALE_LOCATION_MIN` is only used when nothing fresher is free). Atomic: two dispatchers cannot claim the same ambulance (loser gets `409 AMBULANCE_UNAVAILABLE`). Replacing an ambulance that is already on scene or transporting is refused with `409 AMBULANCE_ON_JOB` unless `force: true` (for example a breakdown). Returns `eta_minutes` and `eta_source` (`road` from OSRM when `ROUTING_URL` is set, otherwise `estimate`) |
| `POST /incidents/:id/ambulances` | `{ ambulance_id? }` — send **one more** ambulance once the lead one is assigned (bus crash, pile-up). Omit the id for the nearest free one. `201` with the incident and `added: { ambulance_id, plate_number, eta_minutes, eta_source }`. `409 NO_LEAD_AMBULANCE` before the first ambulance, `409 TOO_MANY_AMBULANCES` past `MAX_EXTRA_AMBULANCES`, `409 AMBULANCE_UNAVAILABLE` for a busy one. The incident lists them in `assignment.extra_ambulances[]`, each with its own `state` and ETA |
| `POST /incidents/:id/ambulances/:ambulanceId/hospital` | `{ hospital_id }` send an **extra** crew's patient to a different hospital from the lead patient (the lead hospital is full, or a burns or paediatric case). Shown in `assignment.extra_ambulances[].hospital`. That hospital sees the patient on its board (`assignment.hospital.role: "additional"`), can acknowledge, hold a bay, divert and admit it, and the crew's app shows its own destination. `409 AMBULANCE_ON_JOB` once the crew has arrived |
| `GET /incidents/:id/notes` | `{ notes: [{ id, body, follow_up, author, created_at, done_at, done_by }] }`. Dispatcher notes are seen only by dispatch and admin. Works on closed incidents |
| `POST /incidents/:id/notes` | `{ body (1–500), follow_up? }` → `201 { notes }`. The timeline records `dispatch_note_added`, never the text, because police and hospitals read the timeline. Each incident carries `open_followups`, the number of follow-ups not yet ticked off |
| `PATCH /incidents/:id/notes/:noteId` | `{ done }` ticks a follow-up off (or back on) → `{ notes }` |
| `DELETE /incidents/:id/ambulances/:ambulanceId` | stand an extra crew down; the ambulance is free again. `409 AMBULANCE_ON_JOB` once that crew is carrying a patient |
| `POST /incidents/:id/hospital` | `{ hospital_id? }` — omit to take the top recommendation. Returns `eta_minutes` and `warnings[]` (e.g. no free bays) |
| `POST /incidents/:id/close` | `{ outcome?: completed\|no_transport\|false_alarm\|cancelled, note? }`. `completed` requires hospital admission first; use `no_transport` when nobody is taken to hospital (for example a fatality). Releases every ambulance (lead and extra) and the police unit, and gives back every trauma bay held for a patient who never arrived, the extra crews' bays included |

### Ambulance crew
| Path | Notes |
|---|---|
| `POST /incidents/:id/ambulance/status` | `{ status: enRoute\|onScene\|transporting\|arrived }` — forward only. Works for the lead crew and for extra crews; an extra crew sees itself in `assignment.ambulance` (`role: "additional"`) and the lead crew in `assignment.lead_ambulance` |

### Hospital
| Path | Notes |
|---|---|
| `POST /incidents/:id/hospital/acknowledge` | `{ reserve_bay? }` — with `reserve_bay: true` one trauma bay is taken off the free count for this patient (`409 NO_FREE_BAY` if none). Body optional |
| `POST /incidents/:id/hospital/reserve-bay` | hold a bay after acknowledging. `409 ALREADY_RESERVED`, `409 NO_FREE_BAY`. Shown to dispatch and the crew as `assignment.hospital.bay_reserved` |
| `POST /incidents/:id/hospital/divert` | `{ reason }` (3–200 chars) — the hospital cannot take the patient. `hospital.state` becomes `diverted`, `hospital.note` holds the reason, a held bay is given back, the crew gets a push, and dispatch picks another hospital |
| `POST /incidents/:id/hospital/admit` | refused after a diversion |

## Resources

| Method & path | Role | Notes |
|---|---|---|
| `GET /hospitals` | staff | with free/total trauma bays |
| `PATCH /hospitals/me/capacity` | hospital | `{ trauma_bays_free, trauma_bays_total? }` |
| `GET /ambulances` | dispatcher, admin | positions + availability |
| `GET /ambulances/me` | ambulance | own vehicle + `is_available` (for the on-duty toggle at startup) |
| `PATCH /ambulances/me/location` | ambulance | `{ lat, lng }` — send every ~10–15 s while on duty |
| `PATCH /ambulances/me/availability` | ambulance | `{ is_available }` — refused mid-job |
| `GET /police-units` | dispatcher, admin | |
| `GET /police-units/me` | police | own unit + `is_available` |
| `PATCH /police-units/me/location` | police | `{ lat, lng }` |
| `PATCH /police-units/me/availability` | police | `{ is_available }` |

## Admin (`admin` only)

`POST/GET /admin/users`, `PATCH /admin/users/:id` (deactivate rather than delete) ·
`POST /admin/hospitals`, `PATCH /admin/hospitals/:id` ·
`POST /admin/ambulances`, `PATCH /admin/ambulances/:id` ·
`POST /admin/police-units`, `PATCH /admin/police-units/:id` ·
`GET /admin/reports/summary?from&to` — counts and average response intervals computed from the audit trail. ·
`GET /admin/mode` → `{ mode, changed_at, changed_by, practice_incidents, open_practice_incidents }` ·
`PUT /admin/mode { mode: "live"|"training", clear_practice? }` — switches the server; with `clear_practice` the practice
incidents are deleted first (returns `cleared`) ·
`POST /admin/practice-incidents { count: 1–8 }` — sample crashes around Harare, training only (`409 LIVE_MODE` otherwise) ·
`DELETE /admin/practice-incidents` — deletes every practice incident and frees the crews, units and bays it held.

## Analytics (`dispatcher`, `admin`)

| Path | Notes |
|---|---|
| `GET /analytics/response-times?from&to` | per stage (`report_to_police_accepted`, `report_to_police_on_scene`, `report_to_ambulance_assigned`, `ambulance_assigned_to_on_scene`, `report_to_ambulance_on_scene`, `report_to_hospital_admission`): `n`, `avg_s`, `p50_s` (median), `p90_s`. Also `eta_accuracy { n, mean_error_min, mean_abs_error_min, within_3_min_pct }` (lead crew, ETA vs real arrival) and `severity_corrected` |
| `GET /analytics/incidents.csv?from&to` | one line per incident with every stage time, for a spreadsheet |
| `GET /analytics/handover` | the shift handover: `{ generated_at, open: [incident], followups: [{ incident_id, reference_number, status, severity, id, body, author, created_at }] }`, every open incident and every follow-up nobody has ticked off |
| `GET /analytics/hotspots?days=90&radius_m=250&min_count=2` | accident black spots: incidents within `radius_m` of each other grouped, with centre, `count`, per-severity counts, `last_at` and a weighted `score` (fatal 5, critical 3, serious 2, minor 1). False alarms are left out |

## USSD

`POST /ussd?key=<USSD_SECRET>` — Africa's Talking callback format (form-encoded `sessionId, serviceCode, phoneNumber, text`). Replies `CON …` / `END …`. USSD has no GPS, so the reporter picks an area from a list; the incident is stored with `location_accuracy: "approximate"` and the caller's number so the dispatcher can phone back to confirm the exact spot.

## SMS

`POST /sms?key=<SMS_SECRET>` — Africa's Talking inbound-SMS format (form-encoded `from, to, text, date, id`). The text is read loosely, for example `ACCIDENT Mbare 3 bleeding`: any known area name, the first number as the number hurt, and words like *dead*, *unconscious*, *bleeding* or *minor* for severity (unknown wording counts as serious). Returns `{ reply, sent, incident }`; `reply` is also sent back by SMS when `AT_USERNAME` and `AT_API_KEY` are set. Like USSD reports, SMS reports are `approximate` and keep the sender's number.

### Text messages to the reporter

When a report carries a phone number (USSD, SMS and phoned-in reports), the reporter gets a text when the first
ambulance is on its way and when the incident is closed. Sent through Africa's Talking when `AT_USERNAME` and
`AT_API_KEY` are set, otherwise logged. `SMS_FOLLOWUP=false` turns these off.

## Training mode

Training mode makes a practice server for teaching new dispatchers, crews and hospital staff: no push notification
and no SMS leaves the server, `GET /health` returns `{ status: "ok", training: true }`, and every app (both web apps and
the three phone apps) shows a training banner on every screen.

An administrator switches it with `PUT /admin/mode` (in the dispatch console: *Admin > Server mode*). The choice is
saved in `app_settings`, survives restarts, and every running copy of the API re-reads it every 30 seconds.
`TRAINING_MODE` is only the starting value for a server where nobody has used the switch yet.

Incidents created in training are stored with `is_practice: true` and shown with a *practice* tag. They never merge
with a real report (or a real one with them), alert nobody, and are counted only in training: the reports and analytics
show practice figures in training and real ones when live. `npm run training:seed` and `POST /admin/practice-incidents`
add sample ones; both refuse on a live server. In production, `db/migrate.js --seed` does not load the practice accounts
once the server is live.

## Rate limits

Counters are kept in PostgreSQL (`RATE_LIMIT_STORE=postgres`, the default), so they survive restarts and are shared by every server process. A limited request gets `429 RATE_LIMITED`. If the database cannot be reached the request is allowed.

## Real-time (Socket.IO)

Connect to the server root. Staff: `io(url, { auth: { token } })`. Citizens: connect with no token, then `socket.emit('watch', incidentId, ack)`.

| Event | Sent to | Payload |
|---|---|---|
| `incident:new` | dispatch/admin; the alerted police unit | `{ event, incident }` |
| `incident:update` | dispatch/admin; assigned police/ambulance/hospital; the citizen who watches that incident | `{ event, incident }` — citizens get the public view only |
| `incident:unassigned` | a resource that was removed from an incident (police decline, ambulance/hospital reassigned) | `{ incident_id }` |
| `resource:location` | dispatch/admin | `{ kind: 'ambulance'\|'police', id, lat, lng, at }` |
| `hospital:capacity` | dispatch/admin | hospital row |
| `mode` | every socket | `{ mode: 'live'\|'training', training }`, when an administrator switches the server |
| `incidents:removed` | every socket | `{ ids, reason: 'practice_cleared' }`: drop these incidents from the screen |
| `auth:expired` | the staff socket | sent just before the server disconnects it |
| `presence` | dispatch/admin | `{ viewers: [{ user_id, name, incident_id }] }`: which incident each dispatcher has open, so two people do not work the same call without knowing. A desk socket announces its own with `socket.emit('viewing', incidentId \| null)`; the server forgets it on disconnect |

`event` values on the socket: `incident_created`, `duplicate_report_merged`, `police_notified`, `police_accepted`, `police_declined`, `police_assigned`, `police_escalated`, `police_unresponsive`, `police_on_scene`, `scene_updated`, `scene_cleared`, `case_reference_recorded`, `ambulance_assigned`, `ambulance_en_route`, `ambulance_on_scene`, `ambulance_transporting`, `ambulance_arrived_at_hospital`, `hospital_notified`, `hospital_acknowledged`, `patient_admitted`, `incident_closed`, `photo_attached`, `extra_ambulance_assigned`, `extra_ambulance_released`, `dispatch_note_added`. Sending an extra crew to its own hospital raises `hospital_notified` with the crew's plate in the timeline note.

The audit trail (`GET /incidents/:id/timeline`) is slightly finer-grained: it also distinguishes `ambulance_reassigned`, `hospital_reassigned` and `incident_closed_completed|no_transport|false_alarm|cancelled`.

`police_escalated` is written when the alerted unit did not accept or decline within `POLICE_ACK_TIMEOUT_MIN` and the next nearest unit was alerted. `police_unresponsive` means no other unit was left, so dispatch should phone the station; it is raised once per alert.

Push (FCM) is sent to police on new incidents, to the ambulance crew on assignment/cancellation, and to the hospital on pre-arrival notice.
