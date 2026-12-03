// Outgoing SMS through Africa's Talking. Without AT_USERNAME and AT_API_KEY, and always in training mode, messages are
// only logged (and kept in `outbox` outside production, which the tests read). Sending never throws.
const config = require('../config');

const outbox = []; // the last few messages, newest last (not kept in production)

async function sendSms(to, message) {
  if (!to) return false;
  if (config.env !== 'production') { outbox.push({ to, message, at: new Date() }); if (outbox.length > 50) outbox.shift(); }
  if (config.trainingMode || !config.atUsername || !config.atApiKey) {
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
    console.error('[sms] send failed:', err.message);
    return false;
  }
}

module.exports = { sendSms, outbox };
