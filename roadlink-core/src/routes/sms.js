// SMS reporting gateway, for phones with no data bundle and for people who find USSD menus hard.
//
// Written against the Africa's Talking inbound-SMS callback: a form-encoded POST with `from`, `to`, `text`, `date`
// and `id`. The citizen texts a short message to the RoadLink short code, for example
//
//     ACCIDENT Avondale 3 critical
//     accident at mbare musika, 2 people bleeding
//
// The message is read loosely: the area is any known area named in it, the first number is the number of people
// hurt, and words such as "dead", "unconscious" or "bleeding" set the severity. Like a USSD report it carries no GPS,
// so it is stored with location_accuracy 'approximate' and the reporter's number for the dispatcher to call back.
//
// The reply goes back as an SMS when Africa's Talking credentials are configured (AT_USERNAME, AT_API_KEY), and is
// also returned in the HTTP response body so another gateway can relay it.
const crypto = require('crypto');
const express = require('express');
const config = require('../config');
const { query } = require('../db');
const { createIncident } = require('../services/incidentService');
const { limiter: makeLimiter } = require('../middleware/rateLimit');

const router = express.Router();

const SEVERITY_WORDS = [
  ['fatal', /\b(fatal|dead|died|death|deceased|killed)\b/],
  ['critical', /\b(critical|unconscious|not breathing|trapped|stuck|burning|fire)\b/],
  ['minor', /\b(minor|small|scratch|scratches|no one hurt|nobody hurt)\b/],
  ['serious', /\b(serious|bleeding|injured|hurt|broken)\b/],
];

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

/**
 * Read a free-text SMS. `areas` is [{ name, lat, lng }]. Returns { kind: 'help' } for an empty message or "help",
 * { kind: 'no_area' } when no known area is named, or { kind: 'report', area, victims, severity }.
 */
function parseSms(text, areas) {
  const t = norm(text);
  if (!t || /^(help|info|menu|\?)$/.test(t)) return { kind: 'help' };

  // The longest matching area name wins ("Mbare Musika" before "Mbare").
  const area = [...areas].sort((a, b) => b.name.length - a.name.length).find((a) => {
    const name = norm(a.name);
    return name && new RegExp(`(^| )${name.replace(/ /g, ' ?')}( |$)`).test(t);
  });
  if (!area) return { kind: 'no_area' };

  const n = (t.replace(norm(area.name), ' ').match(/\b(\d{1,3})\b/) || [])[1];
  const victims = n ? Math.min(500, Math.max(1, Number(n))) : 1;
  // Unknown wording is treated as serious: better to over-send than to under-send.
  const severity = (SEVERITY_WORDS.find(([, re]) => re.test(t)) || ['serious'])[0];
  return { kind: 'report', area, victims, severity };
}

function secretOk(provided) {
  if (!config.smsSecret || !provided) return false;
  const a = Buffer.from(String(provided));
  const b = Buffer.from(config.smsSecret);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Send an SMS through Africa's Talking if configured; otherwise just log it. Never throws. */
async function sendSms(to, message) {
  if (!config.atUsername || !config.atApiKey || !to) {
    if (config.env !== 'test') console.log(`[sms:dry-run] -> ${to}: ${message}`);
    return false;
  }
  try {
    const host = config.atUsername === 'sandbox' ? 'api.sandbox.africastalking.com' : 'api.africastalking.com';
    const body = new URLSearchParams({ username: config.atUsername, to, message, ...(config.atSenderId ? { from: config.atSenderId } : {}) });
    const res = await fetch(`https://${host}/version1/messaging`, {
      method: 'POST', body, headers: { apiKey: config.atApiKey, Accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return true;
  } catch (err) {
    console.error('[sms] reply failed:', err.message);
    return false;
  }
}

const limiter = makeLimiter('sms', {
  windowMs: 60 * 1000, limit: 120,
  skip: (req) => config.env === 'test' || secretOk(req.query.key),
});

router.post('/', limiter, express.urlencoded({ extended: false }), async (req, res) => {
  if (!secretOk(req.query.key)) return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Bad gateway key' } });

  const from = String(req.body.from || '').slice(0, 20);
  const { rows: areas } = await query(
    `SELECT name, ST_Y(location::geometry) AS lat, ST_X(location::geometry) AS lng FROM known_areas ORDER BY sort_order`);
  const parsed = parseSms(req.body.text, areas);

  let reply;
  let incident = null;
  if (parsed.kind === 'report') {
    const { row, merged } = await createIncident({
      lat: parsed.area.lat, lng: parsed.area.lng, severity: parsed.severity, victim_count: parsed.victims,
      description: `SMS: ${String(req.body.text || '').trim().slice(0, 300)}`,
      source: 'sms', location_accuracy: 'approximate', location_label: parsed.area.name,
      reporter_phone: from || undefined,
    });
    incident = { id: row.id, reference_number: row.reference_number, merged };
    reply = `RoadLink: report received, ref ${row.reference_number}${merged ? ' (already reported)' : ''}. Help is being sent to ${parsed.area.name}. Keep your phone on, we may call you.`;
  } else {
    const list = areas.slice(0, 6).map((a) => a.name).join(', ');
    reply = parsed.kind === 'help'
      ? `RoadLink: to report a crash, text ACCIDENT, the area, how many are hurt and how bad. Example: ACCIDENT ${areas[0] ? areas[0].name : 'Avondale'} 2 serious`
      : `RoadLink: we could not tell where the crash is. Text ACCIDENT and one of: ${list}. Or call the emergency line.`;
  }
  const sent = await sendSms(from, reply);
  res.json({ reply, sent, incident });
});

module.exports = router;
module.exports.parseSms = parseSms;
