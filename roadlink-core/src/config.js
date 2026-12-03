require('dotenv').config();

const bool = (v, d = false) => (v === undefined || v === '' ? d : ['1', 'true', 'yes'].includes(String(v).toLowerCase()));
const num = (v, d) => (v === undefined || v === '' || Number.isNaN(Number(v)) ? d : Number(v));

const config = {
  env: process.env.NODE_ENV || 'development',
  port: num(process.env.PORT, 3000),
  databaseUrl: process.env.DATABASE_URL || 'postgres://postgres:postgres@localhost:5432/roadlink',
  corsOrigins: (process.env.CORS_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean),
  jwtSecret: process.env.JWT_SECRET || 'change-me-in-production',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '12h',
  seedPassword: process.env.SEED_PASSWORD || 'ChangeMe123!',
  geofenceZw: bool(process.env.GEOFENCE_ZW, false),
  duplicateRadiusM: num(process.env.DUPLICATE_RADIUS_M, 150),
  duplicateWindowMin: num(process.env.DUPLICATE_WINDOW_MIN, 30),
  // A position older than this is treated as stale: flagged in recommendations and never preferred by auto-dispatch.
  staleLocationMin: num(process.env.STALE_LOCATION_MIN, 10),
  // If the alerted police unit has not accepted or declined within this time, alert the next nearest unit.
  policeAckTimeoutMin: num(process.env.POLICE_ACK_TIMEOUT_MIN, 3),
  escalationIntervalSec: num(process.env.ESCALATION_INTERVAL_SEC, 30),
  // Dispatch is warned if an open incident still has no ambulance this long after the report.
  // Hospital bay numbers older than this are flagged as unreliable (a hospital updates them by hand, so this is
  // hours rather than the minutes that apply to a moving ambulance).
  hospitalCapacityStaleMin: num(process.env.HOSPITAL_CAPACITY_STALE_MIN, 60),
  ambulanceAlertMin: num(process.env.AMBULANCE_ALERT_MIN, 2),
  // Extra ambulances a dispatcher may send to one incident on top of the first (lead) crew.
  maxExtraAmbulances: num(process.env.MAX_EXTRA_AMBULANCES, 5),
  // Per-IP limit on anonymous reports. Mobile networks often put many people behind one address, so keep this generous.
  reportRateLimitPerMin: num(process.env.REPORT_RATE_LIMIT_PER_MIN, 60),
  etaAvgSpeedKmh: num(process.env.ETA_AVG_SPEED_KMH, 35),
  // Road routing (optional): an OSRM server. Empty = use the straight-line estimate above.
  routingUrl: process.env.ROUTING_URL || '',
  routingTimeoutMs: num(process.env.ROUTING_TIMEOUT_MS, 1500),
  // OSRM assumes empty roads; multiply its times by this to allow for traffic.
  routingTrafficFactor: num(process.env.ROUTING_TRAFFIC_FACTOR, 1.3),
  // Where rate-limit counters live: 'postgres' (survives restarts, shared by every server process) or 'memory'.
  rateLimitStore: (process.env.RATE_LIMIT_STORE || 'postgres').toLowerCase(),
  // SMS reporting gateway (Africa's Talking inbound SMS). Falls back to the USSD key if not set separately.
  smsSecret: process.env.SMS_SECRET || process.env.USSD_SECRET || '',
  // Optional: send SMS replies through Africa's Talking. Without these, replies are only logged.
  atUsername: process.env.AT_USERNAME || '',
  atApiKey: process.env.AT_API_KEY || '',
  atSenderId: process.env.AT_SENDER_ID || '',
  // Text the reporter when an ambulance is on its way and when the incident closes (only reports that carry a
  // phone number: USSD, SMS and phoned-in reports). Off with SMS_FOLLOWUP=false.
  smsFollowup: bool(process.env.SMS_FOLLOWUP, true),
  // A practice server: no push alerts and no SMS go out, and every screen shows a training banner.
  trainingMode: bool(process.env.TRAINING_MODE, false),
  firebaseServiceAccountJson: process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '',
  uploadDir: process.env.UPLOAD_DIR || './uploads',
  // Set to 1 when running behind a reverse proxy / PaaS (Render, Railway, Nginx) so rate limits see real client IPs.
  trustProxy: process.env.TRUST_PROXY === undefined || process.env.TRUST_PROXY === '' ? false : Number(process.env.TRUST_PROXY),
  ussdSecret: process.env.USSD_SECRET || '',
};

// Zimbabwe bounding box (approximate) used by the optional geofence.
config.zwBounds = { minLat: -22.5, maxLat: -15.5, minLng: 25.0, maxLng: 33.2 };

if (config.env === 'production' && config.jwtSecret === 'change-me-in-production') {
  throw new Error('JWT_SECRET must be set in production.');
}

if (config.env === 'production' && config.trustProxy === false) {
  console.warn('[config] TRUST_PROXY is not set. Behind a reverse proxy every client will share one IP and one rate limit; set TRUST_PROXY=1.');
}

if (config.env === 'production' && config.corsOrigins.length === 0) {
  console.warn('[config] CORS_ORIGINS is not set: browser apps on other origins (the hospital dashboard) will be blocked. Mobile apps are unaffected.');
}

if (config.env === 'production' && !config.ussdSecret) {
  console.warn('[config] USSD_SECRET is not set: the /ussd endpoint will reject all requests until it is.');
}

module.exports = config;
