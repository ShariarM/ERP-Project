import pool from '../config/db.js';
import { notifyUser } from './notification.service.js';
import { isMailConfigured } from './mailer.js';

// Which records have a timeline, who may open it, and where its notifications should link.
// 'sales_order' is accepted as another name for 'sales'.
const ENTITIES = {
  customer: { table: 'customers',      label: 'Customer',      roles: ['admin', 'sales'],                                 link: '/pages/customers/index.html' },
  sales:    { table: 'sales',          label: 'Sale',          roles: ['admin', 'accounting', 'sales'],                   link: '/pages/accounting/index.html' },
  leave:    { table: 'leave_requests', label: 'Leave request', roles: ['admin', 'sales', 'accounting', 'marketing'],      link: '/pages/leave/index.html' }
};
const ALIASES = { sales_order: 'sales' };
export const MAX_COMMENT_LENGTH = 1000;

const fail = (status, message) => Object.assign(new Error(message), { status });

export function normalizeEntityType(type) {
  const key = ALIASES[String(type)] || String(type);
  return Object.hasOwn(ENTITIES, key) ? key : null;
}

/** Writes a system 'activity' line. `db` can be the pool or a connection inside a transaction. */
export async function addActivity(db, { entityType, entityId, message, actor = null }) {
  await db.query(
    `INSERT INTO activity_logs (entity_type, entity_id, entry_type, message, actor_id, actor_role)
     VALUES (?, ?, 'activity', ?, ?, ?)`,
    [entityType, entityId, String(message).slice(0, MAX_COMMENT_LENGTH), actor?.id ?? null, actor?.role ?? null]
  );
}

// Throws 404 / 403 unless this user may see the record's timeline. Returns { type, config, ownerId }.
async function assertAccess(entityType, entityId, user) {
  const type = normalizeEntityType(entityType);
  if (!type) throw fail(400, 'Unknown record type');
  if (!Number.isInteger(entityId) || entityId <= 0) throw fail(400, 'Invalid record id');
  const config = ENTITIES[type];

  if (!config.roles.includes(user.role)) throw fail(403, 'Forbidden: Insufficient permissions');
  const [rows] = await pool.query(
    `SELECT id${type === 'leave' ? ', user_id' : ''} FROM ${config.table} WHERE id = ?`, [entityId]);
  if (!rows.length) throw fail(404, `${config.label} not found`);

  // A leave request is private to its owner and the admins
  const ownerId = type === 'leave' ? rows[0].user_id : null;
  if (type === 'leave' && user.role !== 'admin' && Number(ownerId) !== Number(user.id)) {
    throw fail(403, 'Forbidden: Insufficient permissions');
  }
  return { type, config, ownerId };
}

export async function getTimeline(entityType, entityId, user, limit = 200) {
  const { type } = await assertAccess(entityType, entityId, user);
  const safeLimit = Math.min(Math.max(Number(limit) || 200, 1), 500);
  const [rows] = await pool.query(
    `SELECT * FROM (
        SELECT a.id, a.entry_type, a.message, a.actor_id, a.actor_role, a.created_at,
               u.username AS actor_name
          FROM activity_logs a LEFT JOIN users u ON u.id = a.actor_id
         WHERE a.entity_type = ? AND a.entity_id = ?
         ORDER BY a.created_at DESC, a.id DESC LIMIT ?
     ) latest ORDER BY created_at ASC, id ASC`,
    [type, entityId, safeLimit]
  );
  return rows;
}

// @username mentions. Usernames are made of letters, digits, dots, dashes and underscores.
export function extractMentions(text) {
  const names = new Set();
  for (const m of String(text).matchAll(/(?:^|[^A-Za-z0-9._-])@([A-Za-z0-9._-]+)/g)) {
    const name = m[1].replace(/[.-]+$/, ''); // "thanks @sam." -> "sam"
    if (name) names.add(name.toLowerCase());
  }
  return [...names];
}

export async function addComment(entityType, entityId, user, rawMessage) {
  const message = String(rawMessage ?? '').trim();
  if (!message) throw fail(400, 'Write a comment first');
  if (message.length > MAX_COMMENT_LENGTH) throw fail(400, `Comment is too long (max ${MAX_COMMENT_LENGTH} characters)`);

  const { type, config, ownerId } = await assertAccess(entityType, entityId, user);

  const [result] = await pool.query(
    `INSERT INTO activity_logs (entity_type, entity_id, entry_type, message, actor_id, actor_role)
     VALUES (?, ?, 'comment', ?, ?, ?)`,
    [type, entityId, message, user.id, user.role]
  );

  // After the insert: a failed notification must never lose the comment
  try {
    await notifyAboutComment({ type, config, ownerId, entityId, user, message });
  } catch (error) {
    console.error('Chatter notification failed:', error);
  }

  const [rows] = await pool.query(
    `SELECT a.id, a.entry_type, a.message, a.actor_id, a.actor_role, a.created_at, u.username AS actor_name
       FROM activity_logs a LEFT JOIN users u ON u.id = a.actor_id WHERE a.id = ?`, [result.insertId]);
  return rows[0];
}

async function notifyAboutComment({ type, config, ownerId, entityId, user, message }) {
  const recipients = new Map(); // userId -> 'mention' | 'comment'  (a mention wins)
  const canSee = (u) => config.roles.includes(u.role) &&
    (type !== 'leave' || u.role === 'admin' || Number(u.id) === Number(ownerId));

  // 1) people who were @mentioned (and are allowed to see this record)
  const names = extractMentions(message);
  if (names.length) {
    const [users] = await pool.query(
      `SELECT id, role FROM users WHERE LOWER(username) IN (${names.map(() => '?').join(', ')})`, names);
    for (const u of users) if (canSee(u)) recipients.set(Number(u.id), 'mention');
  }

  // 2) a leave request is a conversation between the employee and the admins
  if (type === 'leave') {
    if (Number(user.id) === Number(ownerId)) {
      const [admins] = await pool.query("SELECT id FROM users WHERE role = 'admin'");
      for (const a of admins) if (!recipients.has(Number(a.id))) recipients.set(Number(a.id), 'comment');
    } else if (!recipients.has(Number(ownerId))) {
      recipients.set(Number(ownerId), 'comment');
    }
  }

  recipients.delete(Number(user.id)); // never notify yourself
  const snippet = message.length > 160 ? `${message.slice(0, 157)}...` : message;
  const email = isMailConfigured();

  const results = await Promise.allSettled([...recipients].map(([userId, reason]) => notifyUser({
    userId,
    eventType: reason === 'mention' ? 'chatter.mention' : 'chatter.comment',
    title: reason === 'mention' ? `${user.username} mentioned you` : `New comment from ${user.username}`,
    message: `${config.label} #${entityId}: ${snippet}`,
    link: config.link,
    email: reason === 'mention' && email
  })));
  for (const r of results) if (r.status === 'rejected') console.error('Chatter notification failed:', r.reason);
}
