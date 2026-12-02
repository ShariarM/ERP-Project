import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

import pool from './config/db.js';
import authRoutes from './routes/auth.routes.js';
import customerRoutes from './routes/customer.routes.js';
import salesRoutes from './routes/sales.routes.js';
import attendanceRoutes from './routes/attendance.routes.js';
import leaveRoutes from './routes/leave.routes.js';
import inventoryRoutes from './routes/inventory.routes.js';
import notificationRoutes from './routes/notification.routes.js';
import chatterRoutes from './routes/chatter.routes.js';
import { startDigestScheduler } from './services/digest.scheduler.js';
import { initDatabase } from './models/init-db.js';

const app = express();
app.use(cors());
app.use(express.json());

app.get('/api/health', (_req, res) => res.json({ ok: true }));
app.use('/api/auth', authRoutes);
app.use('/api/customers', customerRoutes);
app.use('/api/sales', salesRoutes);
app.use('/api/accounting', salesRoutes);
app.use('/api/attendance', attendanceRoutes);
app.use('/api/leave', leaveRoutes);
app.use('/api/inventory', inventoryRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/chatter', chatterRoutes);
app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

// In production (e.g. on Render) this server also serves the website built by "npm run build".
// On your PC with "npm run dev" there is no dist folder, so this part does nothing.
const dist = path.resolve(__dirname, '../../dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.use((_req, res) => res.status(404).sendFile(path.join(dist, 'index.html')));
}

const PORT = process.env.PORT || 5000;

// First start on an empty database (e.g. a new cloud database): create everything from db.sql.
async function ensureDatabase() {
  let needsInit = false;
  try {
    const [rows] = await pool.query(
      `SELECT COUNT(*) AS n FROM information_schema.TABLES
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users'`);
    needsInit = rows[0].n === 0;
  } catch (err) {
    if (err.code !== 'ER_BAD_DB_ERROR') throw err;
    needsInit = true;
  }
  if (needsInit) {
    console.log('Empty database found: creating the tables from db.sql ...');
    await initDatabase();
  }
}

async function hasColumn(table, column) {
  const [rows] = await pool.query(
    `SELECT COUNT(*) AS n FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`, [table, column]);
  return rows[0].n > 0;
}

// Brings an older database up to date, so a forgotten re-import of db.sql cannot break the app.
// (db.sql stays the main source; keep the table definitions below in sync with it.)
async function ensureSchema() {
  // users: online status + Firebase link
  const userColumns = [
    ['last_seen_at', 'DATETIME NULL'],
    ['is_logged_in', 'TINYINT(1) NOT NULL DEFAULT 0'],
    ['firebase_uid', 'VARCHAR(128) NULL UNIQUE'],
    ['email', 'VARCHAR(190) NULL']
  ];
  for (const [col, def] of userColumns) {
    if (!(await hasColumn('users', col))) {
      await pool.query(`ALTER TABLE users ADD COLUMN ${col} ${def}`);
      console.log(`+ Added users.${col}`);
    }
  }
  // users.email must be unique (added separately: works on MySQL, MariaDB and TiDB)
  const [idx] = await pool.query(
    `SELECT COUNT(*) AS n FROM information_schema.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND INDEX_NAME = 'uq_users_email'`);
  if (!idx[0].n) await pool.query('ALTER TABLE users ADD UNIQUE KEY uq_users_email (email)');

  // Passwords now live in Firebase, so MySQL must allow an empty password column.
  await pool.query('ALTER TABLE users MODIFY password VARCHAR(255) NULL');

  // sales workflow: existing sales keep counting as revenue ('paid'), new ones start as 'draft'
  if (!(await hasColumn('sales', 'status'))) {
    await pool.query(
      "ALTER TABLE sales ADD COLUMN status ENUM('draft','confirmed','invoiced','paid') NOT NULL DEFAULT 'paid'");
    await pool.query("ALTER TABLE sales ALTER COLUMN status SET DEFAULT 'draft'");
    console.log('+ Added sales.status');
  }

  await pool.query(`CREATE TABLE IF NOT EXISTS workflow_logs (
    id INT AUTO_INCREMENT PRIMARY KEY,
    entity_type VARCHAR(30) NOT NULL,
    entity_id INT NOT NULL,
    from_status VARCHAR(30) NOT NULL,
    to_status VARCHAR(30) NOT NULL,
    changed_by INT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_workflow_entity (entity_type, entity_id),
    CONSTRAINT fk_workflow_user FOREIGN KEY (changed_by) REFERENCES users(id) ON DELETE SET NULL
  )`);

  await pool.query(`CREATE TABLE IF NOT EXISTS notifications (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    event_type VARCHAR(80) NOT NULL,
    title VARCHAR(180) NOT NULL,
    message VARCHAR(1000) NOT NULL,
    link VARCHAR(500) NULL,
    is_read TINYINT(1) NOT NULL DEFAULT 0,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_notifications_user_created (user_id, created_at),
    INDEX idx_notifications_user_unread (user_id, is_read),
    CONSTRAINT fk_notifications_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  )`);

  await pool.query(`CREATE TABLE IF NOT EXISTS email_preferences (
    user_id INT PRIMARY KEY,
    enabled TINYINT(1) NOT NULL DEFAULT 1,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_email_preferences_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  )`);

  await pool.query(`CREATE TABLE IF NOT EXISTS email_logs (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id INT NULL,
    recipient VARCHAR(190) NOT NULL,
    subject VARCHAR(255) NOT NULL,
    event_type VARCHAR(80) NOT NULL,
    status ENUM('queued','sent','failed') NOT NULL DEFAULT 'queued',
    error_message VARCHAR(1000) NULL,
    sent_at DATETIME NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_email_logs_status_created (status, created_at),
    INDEX idx_email_logs_user_created (user_id, created_at),
    CONSTRAINT fk_email_logs_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
  )`);

  await pool.query(`CREATE TABLE IF NOT EXISTS products (
    id INT AUTO_INCREMENT PRIMARY KEY,
    sku VARCHAR(60) NOT NULL UNIQUE,
    name VARCHAR(150) NOT NULL,
    category VARCHAR(100) NULL,
    unit VARCHAR(30) NOT NULL DEFAULT 'pcs',
    cost_price DECIMAL(12,2) NOT NULL DEFAULT 0.00,
    selling_price DECIMAL(12,2) NOT NULL DEFAULT 0.00,
    stock_quantity DECIMAL(12,2) NOT NULL DEFAULT 0.00,
    reorder_level DECIMAL(12,2) NOT NULL DEFAULT 5.00,
    is_active TINYINT(1) NOT NULL DEFAULT 1,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_products_stock (is_active, stock_quantity, reorder_level)
  )`);

  // Low-stock alert tracking for databases created before digest alerts existed
  if (!(await hasColumn('products', 'low_stock_alerted'))) {
    await pool.query('ALTER TABLE products ADD COLUMN low_stock_alerted TINYINT(1) NOT NULL DEFAULT 0');
    console.log('+ Added products.low_stock_alerted');
  }
  if (!(await hasColumn('products', 'low_stock_alerted_at'))) {
    await pool.query('ALTER TABLE products ADD COLUMN low_stock_alerted_at DATETIME NULL');
    console.log('+ Added products.low_stock_alerted_at');
  }

  // Chatter / audit timeline
  await pool.query(`CREATE TABLE IF NOT EXISTS activity_logs (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    entity_type VARCHAR(30) NOT NULL,
    entity_id INT NOT NULL,
    entry_type ENUM('comment','activity') NOT NULL DEFAULT 'comment',
    message VARCHAR(1000) NOT NULL,
    actor_id INT NULL,
    actor_role VARCHAR(30) NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_activity_entity (entity_type, entity_id, created_at),
    CONSTRAINT fk_activity_actor FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL
  )`);

  // One row per day the scheduled digest went out
  await pool.query(`CREATE TABLE IF NOT EXISTS digest_runs (
    run_date DATE PRIMARY KEY,
    recipients INT NOT NULL DEFAULT 0,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`);

  await pool.query(`CREATE TABLE IF NOT EXISTS stock_movements (
    id INT AUTO_INCREMENT PRIMARY KEY,
    product_id INT NOT NULL,
    movement_type ENUM('IN','OUT','ADJUSTMENT') NOT NULL,
    quantity DECIMAL(12,2) NOT NULL,
    stock_after DECIMAL(12,2) NOT NULL,
    note VARCHAR(255) NULL,
    created_by INT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_stock_product_date (product_id, created_at),
    CONSTRAINT fk_stock_product FOREIGN KEY (product_id) REFERENCES products(id),
    CONSTRAINT fk_stock_user FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
  )`);
}

// Prints who the admin is (or will be), so a login problem is easy to diagnose.
async function reportAdminStatus() {
  const configured = (process.env.ADMIN_EMAIL || '').trim();
  const mask = (e) => e.replace(/^(.).*(@.*)$/, '$1***$2');
  if (!configured || configured.toLowerCase() === 'you@example.com') {
    console.warn('WARNING: ADMIN_EMAIL in .env is empty or still the example value. ' +
      'Set it to the email you use to sign up, then restart.');
  }
  const [rows] = await pool.query(
    "SELECT username FROM users WHERE role = 'admin' AND firebase_uid IS NOT NULL");
  if (rows.length) {
    console.log(`Admin account(s): ${rows.map((r) => r.username).join(', ')}`);
  } else if (configured) {
    console.log(`No admin yet. The first login or signup with ${mask(configured)} becomes the admin.`);
  }
}

app.listen(PORT, async () => {
  console.log(`Server on http://localhost:${PORT}`);
  try {
    await ensureDatabase();
    await ensureSchema();
    console.log('Database ready');
    await reportAdminStatus();
    startDigestScheduler();
  } catch (err) {
    console.warn('Database not ready. Is MySQL started and db.sql imported?', err.message);
  }
});
