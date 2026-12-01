import pool, { ALERT_CONFIG } from '../config/db.js';
import { sendDigest } from './notification.service.js';

// Checks once a minute. The first check at/after DIGEST_HOUR (local time) sends the digest, once per day.
// If the server was asleep at that hour (e.g. free hosting), it is sent as soon as the server wakes up.
// digest_runs (one row per day) makes the "once per day" safe even if two server copies are running.
async function tick() {
  const local = new Date(Date.now() + ALERT_CONFIG.digestUtcOffsetHours * 3600 * 1000);
  if (local.getUTCHours() < ALERT_CONFIG.digestHour) return;

  const runDate = local.toISOString().slice(0, 10);
  const [claim] = await pool.query('INSERT IGNORE INTO digest_runs (run_date) VALUES (?)', [runDate]);
  if (!claim.affectedRows) return; // already sent today

  const result = await sendDigest();
  await pool.query('UPDATE digest_runs SET recipients = ? WHERE run_date = ?', [result.recipients, runDate]);
  console.log(`Daily digest ${result.sent ? `sent to ${result.recipients} user(s)` : 'skipped (nothing pending)'}`);
}

export function startDigestScheduler() {
  if (!ALERT_CONFIG.digestEnabled) {
    console.log('Daily digest is off (DIGEST_ENABLED=false).');
    return;
  }
  const run = () => tick().catch(err => console.error('Digest scheduler:', err.message));
  setTimeout(run, 5000).unref();
  setInterval(run, 60 * 1000).unref();
  console.log(`Daily digest scheduled for ${String(ALERT_CONFIG.digestHour).padStart(2, '0')}:00 (UTC${ALERT_CONFIG.digestUtcOffsetHours >= 0 ? '+' : ''}${ALERT_CONFIG.digestUtcOffsetHours}).`);
}
