import pool from '../config/db.js';

// Departments a person may pick on the signup page. "admin" is NOT here on purpose.
export const SIGNUP_ROLES = ['sales', 'marketing', 'accounting'];

// Creates the MySQL row (username + role) for a Firebase account.
// Username = part before the @ (john@x.com -> john). If taken: john-2, john-3, ...
// Returns { status, body }  (status 201 = created, 200 = already existed, 409 = failed)
export async function createUserProfile({ uid, email, role }) {
  const base = email.split('@')[0].replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 40) || 'user';
  for (let i = 1; i <= 50; i++) {
    const username = i === 1 ? base : `${base}-${i}`;
    try {
      const [result] = await pool.query(
        'INSERT INTO users (firebase_uid, username, email, password, role) VALUES (?, ?, ?, NULL, ?)',
        [uid, username, email.toLowerCase(), role]);
      return { status: 201, body: { id: result.insertId, username, role } };
    } catch (err) {
      if (err.code !== 'ER_DUP_ENTRY') throw err;
      if (String(err.sqlMessage).includes('uq_users_email')) {
        return { status: 409, body: { error: 'A user with this email already exists in the system' } };
      }
      // Same Firebase account inserted by a parallel request? Return that row.
      const [again] = await pool.query('SELECT id, username, role FROM users WHERE firebase_uid = ?', [uid]);
      if (again.length) return { status: 200, body: again[0] };
      // otherwise the username was taken: try the next one
    }
  }
  return { status: 409, body: { error: 'Could not create a unique username' } };
}

// The admin is the person whose email equals ADMIN_EMAIL (.env) - but only while NO admin exists yet.
// This works at signup AND at login, so an owner who signed up before ADMIN_EMAIL was set,
// or whose database was recreated, is never locked out.
export function isAdminEmail(email) {
  const configured = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  return Boolean(configured) && String(email || '').trim().toLowerCase() === configured;
}

export async function noAdminYet() {
  const [[{ n }]] = await pool.query(
    "SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND firebase_uid IS NOT NULL");
  return Number(n) === 0;
}

// Returns the admin's profile { id, username, role } if this login should become the admin, else null.
export async function bootstrapAdmin({ uid, email }) {
  if (!isAdminEmail(email) || !(await noAdminYet())) return null;

  const [rows] = await pool.query('SELECT id, username, role FROM users WHERE firebase_uid = ?', [uid]);
  if (rows.length) {                                   // signed up earlier as another role: promote
    await pool.query("UPDATE users SET role = 'admin' WHERE id = ?", [rows[0].id]);
    console.log(`Admin set: ${rows[0].username}`);
    return { ...rows[0], role: 'admin' };
  }
  const created = await createUserProfile({ uid, email, role: 'admin' });  // no profile yet: create it
  if (created.status === 409) return null;
  console.log(`Admin created: ${created.body.username}`);
  return created.body;
}
