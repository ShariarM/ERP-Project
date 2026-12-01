import pool from '../config/db.js';
import { sendEmail, isMailConfigured } from './mailer.js';
import { ALERT_CONFIG } from '../config/db.js';

/** Create an in-app notification and optionally deliver an email. */
export async function notifyUser({ userId, eventType, title, message, link = null, email = false, emailSubject = title, emailText = message }) {
  if (!userId || !eventType || !title || !message) throw new Error('userId, eventType, title and message are required.');
  await pool.query(
    'INSERT INTO notifications (user_id, event_type, title, message, link) VALUES (?, ?, ?, ?, ?)',
    [userId, eventType, title, message, link]
  );
  if (!email) return { inApp: true, email: 'not_requested' };

  const [users] = await pool.query(
    `SELECT u.email, COALESCE(p.enabled, 1) AS email_enabled
       FROM users u LEFT JOIN email_preferences p ON p.user_id = u.id WHERE u.id = ? LIMIT 1`,
    [userId]
  );
  const recipient = users[0]?.email;
  if (!recipient || !Number(users[0].email_enabled)) return { inApp: true, email: 'skipped' };

  const [log] = await pool.query(
    'INSERT INTO email_logs (user_id, recipient, subject, event_type, status) VALUES (?, ?, ?, ?, ?)',
    [userId, recipient, emailSubject, eventType, 'queued']
  );
  try {
    await sendEmail({ to: recipient, subject: emailSubject, text: emailText });
    await pool.query('UPDATE email_logs SET status = ?, sent_at = NOW() WHERE id = ?', ['sent', log.insertId]);
    return { inApp: true, email: 'sent' };
  } catch (error) {
    await pool.query('UPDATE email_logs SET status = ?, error_message = ? WHERE id = ?', ['failed', String(error.message).slice(0, 1000), log.insertId]);
    return { inApp: true, email: 'failed' };
  }
}

export async function listMyNotifications(userId, limit = 30) {
  const safeLimit = Math.min(Math.max(Number(limit) || 30, 1), 100);
  const [rows] = await pool.query(
    `SELECT id, event_type, title, message, link, is_read, created_at
       FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT ?`,
    [userId, safeLimit]
  );
  return rows;
}

export async function markNotificationRead(userId, notificationId) {
  const [result] = await pool.query(
    'UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?',
    [notificationId, userId]
  );
  return result.affectedRows > 0;
}


// Notify all users with selected roles. Email is opt-in per call.
export async function notifyUsersByRole({
  roles,
  excludeUserId = null,
  eventType,
  title,
  message,
  link = null,
  email = false
}) {
  const safeRoles = [...new Set(
    (roles || []).filter(role => typeof role === 'string' && role.trim())
  )];

  if (!safeRoles.length) return { notified: 0 };

  const placeholders = safeRoles.map(() => '?').join(', ');
  const [users] = await pool.query(
    `SELECT id FROM users WHERE role IN (${placeholders})`,
    safeRoles
  );

  const recipients = users.filter(
    user => excludeUserId == null || Number(user.id) !== Number(excludeUserId)
  );

  const results = await Promise.allSettled(
    recipients.map(user => notifyUser({
      userId: user.id,
      eventType,
      title,
      message,
      link,
      email
    }))
  );

  for (const result of results) {
    if (result.status === 'rejected') {
      console.error('Role notification delivery failed:', result.reason);
    }
  }

  return {
    notified: results.filter(result => result.status === 'fulfilled').length
  };
}


// =====================================================================
// Low-stock + pending-approval alerts and the digest
// =====================================================================

const DIGEST_LINK = '/pages/admin/dashboard.html';
const clip = (text, max) => (text.length > max ? `${text.slice(0, max - 3)}...` : text);
const num = (n) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });

/** Active products at or below their reorder level (the same rule the inventory page uses). */
export async function getLowStockItems() {
  const [rows] = await pool.query(
    `SELECT id, sku, name, unit, stock_quantity, reorder_level, low_stock_alerted, low_stock_alerted_at
       FROM products
      WHERE is_active = 1 AND stock_quantity <= reorder_level
      ORDER BY stock_quantity ASC, name`
  );
  return rows;
}

/** Pending leave requests: how many, how many have waited longer than PENDING_OVERDUE_HOURS, and the oldest few. */
export async function getPendingLeaveSummary(limit = 5) {
  const [rows] = await pool.query(
    `SELECT l.id, u.username, l.type,
            DATE_FORMAT(l.start_date, '%Y-%m-%d') AS start_date,
            DATE_FORMAT(l.end_date, '%Y-%m-%d') AS end_date,
            TIMESTAMPDIFF(HOUR, l.created_at, NOW()) AS waiting_hours
       FROM leave_requests l JOIN users u ON u.id = l.user_id
      WHERE l.status = 'pending'
      ORDER BY l.created_at ASC, l.id ASC`
  );
  const overdue = rows.filter(r => Number(r.waiting_hours) >= ALERT_CONFIG.pendingOverdueHours).length;
  return {
    count: rows.length,
    overdue,
    overdue_after_hours: ALERT_CONFIG.pendingOverdueHours,
    oldest_hours: rows.length ? Number(rows[0].waiting_hours) : 0,
    items: rows.slice(0, limit).map(r => ({ ...r, waiting_hours: Number(r.waiting_hours) }))
  };
}

/** Sales orders waiting for someone: drafts need confirming, confirmed orders need an invoice. */
export async function getPendingSalesSummary() {
  const [rows] = await pool.query(
    `SELECT status, COUNT(*) AS n FROM sales WHERE status IN ('draft', 'confirmed') GROUP BY status`);
  const n = (status) => Number(rows.find(r => r.status === status)?.n || 0);
  return { draft: n('draft'), confirmed: n('confirmed'), total: n('draft') + n('confirmed') };
}

export async function buildDigest() {
  const [lowStock, leave, sales] = await Promise.all([
    getLowStockItems(), getPendingLeaveSummary(), getPendingSalesSummary()
  ]);
  return {
    generated_at: new Date().toISOString(),
    total: lowStock.length + leave.count + sales.total,
    lowStock, leave, sales
  };
}

/** Turns a digest into a short in-app message and a longer plain-text email body. */
export function formatDigest(digest) {
  const { lowStock, leave, sales } = digest;
  const parts = [];
  if (lowStock.length) parts.push(`${lowStock.length} low-stock item${lowStock.length === 1 ? '' : 's'}`);
  if (leave.count) parts.push(`${leave.count} pending leave request${leave.count === 1 ? '' : 's'}${leave.overdue ? ` (${leave.overdue} overdue)` : ''}`);
  if (sales.total) parts.push(`${sales.total} order${sales.total === 1 ? '' : 's'} waiting for action`);

  const title = parts.length ? 'Daily digest: items need attention' : 'Daily digest: all clear';
  let message = parts.length ? `${parts.join(' · ')}.` : 'Nothing is low on stock or waiting for approval.';
  if (lowStock.length) {
    message += ` Lowest stock: ${lowStock.slice(0, 3).map(p => `${p.name} (${num(p.stock_quantity)})`).join(', ')}.`;
  }

  const lines = ['ERP daily digest', ''];
  lines.push(`LOW STOCK (${lowStock.length})`);
  lines.push(...(lowStock.length
    ? lowStock.map(p => `  - ${p.name} [${p.sku}]: ${num(p.stock_quantity)} ${p.unit} left, reorder level ${num(p.reorder_level)}`)
    : ['  Nothing is below its reorder level.']));
  lines.push('', `PENDING LEAVE REQUESTS (${leave.count}${leave.overdue ? `, ${leave.overdue} waiting over ${leave.overdue_after_hours}h` : ''})`);
  lines.push(...(leave.count
    ? leave.items.map(l => `  - ${l.username}: ${l.type} ${l.start_date} to ${l.end_date}, waiting ${l.waiting_hours}h`)
    : ['  No requests are waiting.']));
  if (leave.count > leave.items.length) lines.push(`  ...and ${leave.count - leave.items.length} more`);
  lines.push('', `SALES ORDERS WAITING (${sales.total})`);
  lines.push(`  - ${sales.draft} draft order${sales.draft === 1 ? '' : 's'} to confirm`);
  lines.push(`  - ${sales.confirmed} confirmed order${sales.confirmed === 1 ? '' : 's'} to invoice`);

  return { title, message: clip(message, 950), text: lines.join('\n') };
}

/**
 * Sends the digest to every user whose role is in DIGEST_RECIPIENT_ROLES (in-app, plus email when SMTP is set up).
 * Without `force`, an empty digest is not sent. Used by the daily scheduler and the admin "Send now" button.
 */
export async function sendDigest({ force = false } = {}) {
  const digest = await buildDigest();
  if (!digest.total && !force) return { sent: false, reason: 'nothing_pending', total: 0, recipients: 0 };

  const { title, message, text } = formatDigest(digest);
  const roles = ALERT_CONFIG.digestRoles;
  const [users] = await pool.query(`SELECT id FROM users WHERE role IN (${roles.map(() => '?').join(', ')})`, roles);
  const email = ALERT_CONFIG.digestEmail && isMailConfigured();

  const results = await Promise.allSettled(users.map(u => notifyUser({
    userId: u.id, eventType: 'digest.daily', title, message, link: DIGEST_LINK,
    email, emailSubject: `[ERP] ${title}`, emailText: text
  })));
  for (const r of results) if (r.status === 'rejected') console.error('Digest delivery failed:', r.reason);

  return {
    sent: true, total: digest.total,
    recipients: results.filter(r => r.status === 'fulfilled').length,
    email
  };
}

/** Instant alert: a product just dropped to/below its reorder level. */
export async function notifyLowStock({ product, stockAfter, excludeUserId = null }) {
  const out = Number(stockAfter) <= 0;
  return notifyUsersByRole({
    roles: ALERT_CONFIG.lowStockAlertRoles,
    excludeUserId,
    eventType: 'inventory.low_stock',
    title: out ? 'Out of Stock' : 'Low Stock Alert',
    message: out
      ? `${product.name} (${product.sku}) is out of stock. Reorder level: ${num(product.reorder_level)}.`
      : `${product.name} (${product.sku}) is at or below its reorder level. Current stock: ${num(stockAfter)}, reorder level: ${num(product.reorder_level)}.`,
    link: '/pages/inventory/index.html',
    email: isMailConfigured()
  });
}
