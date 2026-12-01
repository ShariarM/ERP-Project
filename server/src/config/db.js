import mysql from 'mysql2/promise';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

// Connection settings, shared by the app and by the db:init script.
// Cloud databases (TiDB Cloud, Aiven, ...) require an encrypted connection: set DB_SSL=true.
export function connectionConfig() {
  const config = {
    host: process.env.DB_HOST || 'localhost',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    port: Number(process.env.DB_PORT) || 3306
  };
  if (String(process.env.DB_SSL).toLowerCase() === 'true') {
    config.ssl = {
      minVersion: 'TLSv1.2',
      // Set DB_SSL_REJECT_UNAUTHORIZED=false only if your provider uses its own certificate authority
      rejectUnauthorized: String(process.env.DB_SSL_REJECT_UNAUTHORIZED).toLowerCase() !== 'false'
    };
  }
  return config;
}

export const DB_NAME = process.env.DB_NAME || 'erp_db';

// ---- Alert / digest settings (all optional, see .env.example) ----
const num = (v, fallback) => (v === undefined || String(v).trim() === '' || !Number.isFinite(Number(v))) ? fallback : Number(v);
const flag = (v, fallback) => (v === undefined || String(v).trim() === '') ? fallback : String(v).toLowerCase() === 'true';
const ROLES = ['admin', 'sales', 'marketing', 'accounting'];
const roleList = (v, fallback) => {
  const list = String(v || fallback).split(',').map(r => r.trim().toLowerCase()).filter(r => ROLES.includes(r));
  return list.length ? list : fallback.split(',');
};

export const ALERT_CONFIG = {
  // Reorder level given to a new product when the form leaves it empty
  defaultReorderLevel: Math.max(0, num(process.env.DEFAULT_REORDER_LEVEL, 5)),
  // Who gets the instant "stock fell below the reorder level" alert
  lowStockAlertRoles: roleList(process.env.LOW_STOCK_ALERT_ROLES, 'admin,accounting'),
  // Daily digest: on/off, local hour (0-23) it is sent, that local clock's offset from UTC, who receives it
  digestEnabled: flag(process.env.DIGEST_ENABLED, true),
  digestHour: Math.min(23, Math.max(0, Math.floor(num(process.env.DIGEST_HOUR, 9)))),
  digestUtcOffsetHours: num(process.env.DIGEST_UTC_OFFSET_HOURS, 6), // Dhaka, like the rest of the app
  digestRoles: roleList(process.env.DIGEST_RECIPIENT_ROLES, 'admin'),
  digestEmail: flag(process.env.DIGEST_EMAIL, true), // still needs SMTP_* to be set
  // A pending leave request older than this many hours is flagged "overdue" in the digest
  pendingOverdueHours: Math.max(1, num(process.env.PENDING_OVERDUE_HOURS, 24))
};

const pool = mysql.createPool({
  ...connectionConfig(),
  database: DB_NAME,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0
});

export default pool;
