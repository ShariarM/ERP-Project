import pool from '../config/db.js';
import { SIGNUP_ROLES, createUserProfile, bootstrapAdmin } from '../services/user.service.js';

// A user counts as "online" if logged in AND the browser pinged within this window.
// The browser pings every 30 s, so 90 s tolerates a missed ping or two.
const ONLINE_WINDOW_SECONDS = 90;

// Presence tracking must never break login, so failures are only logged.
async function markOnline(userId) {
  try {
    await pool.query('UPDATE users SET last_seen_at = NOW(), is_logged_in = 1 WHERE id = ?', [userId]);
  } catch (err) {
    console.warn('presence update failed:', err.message);
  }
}

// Called by the browser right after Firebase signup succeeded: creates the MySQL row that holds the role.
export async function syncUser(req, res) {
  try {
    const { uid, email } = req.firebaseUser;
    if (!email) return res.status(400).json({ error: 'Your Firebase account has no email address' });

    // Already synced (e.g. double click)? Just return it.
    const [existing] = await pool.query('SELECT id, username, role FROM users WHERE firebase_uid = ?', [uid]);
    if (existing.length) {
      const admin = await bootstrapAdmin({ uid, email });   // owner who signed up before ADMIN_EMAIL was set
      return res.json(admin || existing[0]);
    }

    // The FIRST person with ADMIN_EMAIL becomes the admin. Nobody else can ever get "admin":
    // the signup page cannot ask for it.
    const admin = await bootstrapAdmin({ uid, email });
    if (admin) { await markOnline(admin.id); return res.status(201).json(admin); }

    const role = String(req.body?.role ?? '');
    if (!SIGNUP_ROLES.includes(role)) {
      return res.status(400).json({ error: 'Choose a valid department' });
    }
    const created = await createUserProfile({ uid, email, role });
    if (created.status === 201) await markOnline(created.body.id);
    return res.status(created.status).json(created.body);
  } catch (err) {
    console.error('syncUser:', err);
    res.status(500).json({ error: 'Server error during user sync' });
  }
}

// Current user (id, username, role) - read from MySQL by verifyToken
export async function me(req, res) {
  res.json(req.user);
}

// Browser calls this every 30 s while any protected page is open
export async function heartbeat(req, res) {
  await markOnline(req.user.id);
  res.json({ ok: true });
}

// Logout button: mark offline but keep "last seen"
export async function logout(req, res) {
  try {
    await pool.query('UPDATE users SET last_seen_at = NOW(), is_logged_in = 0 WHERE id = ?', [req.user.id]);
  } catch (err) {
    console.warn('presence update failed:', err.message);
  }
  res.json({ ok: true });
}

// Admin only: everyone, with online status
export async function activeUsers(_req, res) {
  try {
    const [rows] = await pool.query(
      `SELECT id, username, role,
              (is_logged_in = 1 AND last_seen_at IS NOT NULL
                 AND TIMESTAMPDIFF(SECOND, last_seen_at, NOW()) <= ?) AS online,
              TIMESTAMPDIFF(SECOND, last_seen_at, NOW()) AS seconds_ago
         FROM users
        ORDER BY online DESC, last_seen_at DESC, username`,
      [ONLINE_WINDOW_SECONDS]
    );
    res.json(rows.map(r => ({
      id: r.id, username: r.username, role: r.role,
      online: Boolean(Number(r.online)),
      seconds_ago: r.seconds_ago === null ? null : Number(r.seconds_ago)
    })));
  } catch (err) {
    console.error('activeUsers:', err);
    res.status(500).json({ error: 'Server error' });
  }
}
