import { listMyNotifications, markNotificationRead, buildDigest, formatDigest, sendDigest } from '../services/notification.service.js';
import { ALERT_CONFIG } from '../config/db.js';

export async function getMyNotifications(req, res) {
  try {
    const rows = await listMyNotifications(req.user.id, req.query.limit);
    res.json(rows);
  } catch (error) {
    console.error('getMyNotifications:', error.message);
    res.status(500).json({ error: 'Could not load notifications' });
  }
}

export async function readMyNotification(req, res) {
  try {
    const updated = await markNotificationRead(req.user.id, Number(req.params.id));
    if (!updated) return res.status(404).json({ error: 'Notification not found' });
    res.json({ ok: true });
  } catch (error) {
    console.error('readMyNotification:', error.message);
    res.status(500).json({ error: 'Could not update notification' });
  }
}

// Admin: what the digest would say right now (also feeds the "Needs attention" panel)
export async function getDigest(req, res) {
  try {
    const digest = await buildDigest();
    res.json({
      ...digest,
      summary: formatDigest(digest),
      schedule: {
        enabled: ALERT_CONFIG.digestEnabled,
        hour: ALERT_CONFIG.digestHour,
        utc_offset_hours: ALERT_CONFIG.digestUtcOffsetHours,
        recipient_roles: ALERT_CONFIG.digestRoles
      }
    });
  } catch (error) {
    console.error('getDigest:', error.message);
    res.status(500).json({ error: 'Could not load the digest' });
  }
}

// Admin: send the digest now, even when nothing is pending
export async function runDigest(req, res) {
  try {
    res.json(await sendDigest({ force: true }));
  } catch (error) {
    console.error('runDigest:', error.message);
    res.status(500).json({ error: 'Could not send the digest' });
  }
}
