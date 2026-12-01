CREATE DATABASE IF NOT EXISTS erp_db
  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE erp_db;

CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(50) UNIQUE NOT NULL,
  email VARCHAR(190) NULL,                         -- filled in at signup (used for notification emails)
  password VARCHAR(255) NULL,                      -- unused: passwords now live in Firebase
  firebase_uid VARCHAR(128) NULL UNIQUE,           -- links this row to the Firebase account
  role ENUM('admin','sales','marketing','accounting') NOT NULL DEFAULT 'sales',
  last_seen_at DATETIME NULL,                      -- last heartbeat from the browser
  is_logged_in TINYINT(1) NOT NULL DEFAULT 0,      -- 1 between login and logout
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_users_email (email)
);

CREATE TABLE IF NOT EXISTS customers (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(100),
  phone VARCHAR(20),
  address TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS sales (
  id INT AUTO_INCREMENT PRIMARY KEY,
  customer_id INT NULL,
  amount DECIMAL(10,2) NOT NULL,
  description VARCHAR(255),
  sale_date DATE NULL,
  status ENUM('draft','confirmed','invoiced','paid') NOT NULL DEFAULT 'draft',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_sales_customer
    FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL
);

-- ---------- Attendance + Leave ----------
CREATE TABLE IF NOT EXISTS attendance (
  id        INT AUTO_INCREMENT PRIMARY KEY,
  user_id   INT NOT NULL,
  date      DATE NOT NULL,
  clock_in  TIME NOT NULL,
  clock_out TIME NULL,
  UNIQUE KEY uq_attendance_user_day (user_id, date),   -- one record per person per day
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS leave_requests (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  user_id    INT NOT NULL,
  type       VARCHAR(30)  NOT NULL,
  start_date DATE         NOT NULL,
  end_date   DATE         NOT NULL,
  reason     VARCHAR(255) NOT NULL,
  status     ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- ---------- Workflow audit log (who moved a sale / leave request to which status) ----------
CREATE TABLE IF NOT EXISTS workflow_logs (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  entity_type VARCHAR(30) NOT NULL,
  entity_id   INT NOT NULL,
  from_status VARCHAR(30) NOT NULL,
  to_status   VARCHAR(30) NOT NULL,
  changed_by  INT NULL,
  created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_workflow_entity (entity_type, entity_id),
  CONSTRAINT fk_workflow_user FOREIGN KEY (changed_by) REFERENCES users(id) ON DELETE SET NULL
);

-- ---------- Chatter / audit timeline (comments + workflow activity on a record) ----------
-- entity_type matches workflow_logs: 'customer', 'sales' (sales orders) or 'leave' (leave requests).
CREATE TABLE IF NOT EXISTS activity_logs (
  id          BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  entity_type VARCHAR(30)  NOT NULL,
  entity_id   INT          NOT NULL,
  entry_type  ENUM('comment','activity') NOT NULL DEFAULT 'comment',
  message     VARCHAR(1000) NOT NULL,
  actor_id    INT NULL,
  actor_role  VARCHAR(30) NULL,
  created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_activity_entity (entity_type, entity_id, created_at),
  CONSTRAINT fk_activity_actor FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL
);

-- One row per day the scheduled digest was sent (stops it being sent twice on the same day).
CREATE TABLE IF NOT EXISTS digest_runs (
  run_date   DATE PRIMARY KEY,
  recipients INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ---------- Inventory ----------
CREATE TABLE IF NOT EXISTS products (
  id INT AUTO_INCREMENT PRIMARY KEY,
  sku VARCHAR(60) NOT NULL UNIQUE,
  name VARCHAR(150) NOT NULL,
  category VARCHAR(100) NULL,
  unit VARCHAR(30) NOT NULL DEFAULT 'pcs',
  cost_price DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  selling_price DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  stock_quantity DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  reorder_level DECIMAL(12,2) NOT NULL DEFAULT 5.00,       -- low-stock threshold: alert when stock <= this
  low_stock_alerted TINYINT(1) NOT NULL DEFAULT 0,          -- 1 = alert already sent for the current breach
  low_stock_alerted_at DATETIME NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_products_stock (is_active, stock_quantity, reorder_level)
);

CREATE TABLE IF NOT EXISTS stock_movements (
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
);

-- ---------- Notifications (in-app bell + optional email) ----------
CREATE TABLE IF NOT EXISTS notifications (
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
);

CREATE TABLE IF NOT EXISTS email_preferences (
  user_id INT PRIMARY KEY,
  enabled TINYINT(1) NOT NULL DEFAULT 1,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_email_preferences_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS email_logs (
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
);

-- Upgrade for databases imported BEFORE the marketing role existed. Safe to run again.
ALTER TABLE users
  MODIFY role ENUM('admin','sales','marketing','accounting') NOT NULL DEFAULT 'sales';

-- Online/offline tracking for the admin dashboard.
-- Adds the two columns to databases created BEFORE this feature. Safe to run again.
SET @c1 := (SELECT COUNT(*) FROM information_schema.COLUMNS
            WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'last_seen_at');
SET @q1 := IF(@c1 = 0, 'ALTER TABLE users ADD COLUMN last_seen_at DATETIME NULL', 'SELECT 1');
PREPARE s1 FROM @q1; EXECUTE s1; DEALLOCATE PREPARE s1;

SET @c2 := (SELECT COUNT(*) FROM information_schema.COLUMNS
            WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'is_logged_in');
SET @q2 := IF(@c2 = 0, 'ALTER TABLE users ADD COLUMN is_logged_in TINYINT(1) NOT NULL DEFAULT 0', 'SELECT 1');
PREPARE s2 FROM @q2; EXECUTE s2; DEALLOCATE PREPARE s2;

-- Firebase login: link column + passwords are no longer stored in MySQL.
-- Upgrades databases created before Firebase was added. Safe to run again.
SET @c3 := (SELECT COUNT(*) FROM information_schema.COLUMNS
            WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'firebase_uid');
SET @q3 := IF(@c3 = 0, 'ALTER TABLE users ADD COLUMN firebase_uid VARCHAR(128) NULL UNIQUE', 'SELECT 1');
PREPARE s3 FROM @q3; EXECUTE s3; DEALLOCATE PREPARE s3;

ALTER TABLE users MODIFY password VARCHAR(255) NULL;

-- Sales workflow (draft > confirmed > invoiced > paid).
-- Sales that already exist keep counting as revenue: they become 'paid'; NEW sales start as 'draft'.
-- Safe to run again.
SET @s0 := (SELECT COUNT(*) FROM information_schema.COLUMNS
            WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sales' AND COLUMN_NAME = 'status');
SET @s1 := IF(@s0 = 0, 'ALTER TABLE sales ADD COLUMN status ENUM(''draft'',''confirmed'',''invoiced'',''paid'') NOT NULL DEFAULT ''paid''', 'SELECT 1');
PREPARE p1 FROM @s1; EXECUTE p1; DEALLOCATE PREPARE p1;
SET @s2 := IF(@s0 = 0, 'ALTER TABLE sales ALTER COLUMN status SET DEFAULT ''draft''', 'SELECT 1');
PREPARE p2 FROM @s2; EXECUTE p2; DEALLOCATE PREPARE p2;

-- users.email for databases created before notifications existed. Safe to run again.
SET @e0 := (SELECT COUNT(*) FROM information_schema.COLUMNS
            WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'email');
SET @e1 := IF(@e0 = 0, 'ALTER TABLE users ADD COLUMN email VARCHAR(190) NULL AFTER username', 'SELECT 1');
PREPARE pe1 FROM @e1; EXECUTE pe1; DEALLOCATE PREPARE pe1;
SET @e2 := (SELECT COUNT(*) FROM information_schema.STATISTICS
            WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND INDEX_NAME = 'uq_users_email');
SET @e3 := IF(@e2 = 0, 'ALTER TABLE users ADD UNIQUE KEY uq_users_email (email)', 'SELECT 1');
PREPARE pe3 FROM @e3; EXECUTE pe3; DEALLOCATE PREPARE pe3;

-- Low-stock alert tracking for databases created BEFORE digest alerts existed. Safe to run again.
SET @l0 := (SELECT COUNT(*) FROM information_schema.COLUMNS
            WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'products' AND COLUMN_NAME = 'low_stock_alerted');
SET @l1 := IF(@l0 = 0, 'ALTER TABLE products ADD COLUMN low_stock_alerted TINYINT(1) NOT NULL DEFAULT 0', 'SELECT 1');
PREPARE pl1 FROM @l1; EXECUTE pl1; DEALLOCATE PREPARE pl1;

SET @l2 := (SELECT COUNT(*) FROM information_schema.COLUMNS
            WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'products' AND COLUMN_NAME = 'low_stock_alerted_at');
SET @l3 := IF(@l2 = 0, 'ALTER TABLE products ADD COLUMN low_stock_alerted_at DATETIME NULL', 'SELECT 1');
PREPARE pl3 FROM @l3; EXECUTE pl3; DEALLOCATE PREPARE pl3;
