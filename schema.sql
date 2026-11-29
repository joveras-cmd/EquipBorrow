-- =====================================================================
-- schema.sql - the empty tables for the CSPC Equipment Borrowing System.
-- Use this on the ONLINE database (no sample data, no passwords inside).
-- Load it into the database your provider gave you (phpMyAdmin "Import",
-- the provider's SQL editor, or:  mysql -h HOST -u USER -p DATABASE < schema.sql).
-- It is safe to run twice: existing tables are kept.
-- =====================================================================

CREATE TABLE IF NOT EXISTS users (
  id                INT AUTO_INCREMENT PRIMARY KEY,
  full_name         VARCHAR(120) NOT NULL,
  email             VARCHAR(160) NOT NULL UNIQUE,
  password_hash     VARCHAR(255) NOT NULL,             -- bcrypt hash, never the password
  role              ENUM('user','admin') NOT NULL DEFAULT 'user',
  college           ENUM('CCS','CEA','CHS','CAS','CTHBM','CTDE') NULL,
  email_verified    TINYINT(1) NOT NULL DEFAULT 0,
  verify_token_hash CHAR(64) NULL,
  verify_expires    DATETIME NULL,
  created_at        TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS assets (
  id              INT AUTO_INCREMENT PRIMARY KEY,
  name            VARCHAR(120) NOT NULL,
  asset_tag       VARCHAR(40)  NOT NULL UNIQUE,
  college         ENUM('CCS','CEA','CHS','CAS','CTHBM','CTDE') NOT NULL,
  category        VARCHAR(60)  NOT NULL DEFAULT 'General',
  quantity        INT NOT NULL DEFAULT 1,
  maintenance_qty INT NOT NULL DEFAULT 0,
  image           VARCHAR(80)  NULL,
  created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_assets_college (college)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS reservations (
  id            INT AUTO_INCREMENT PRIMARY KEY,
  asset_id      INT NOT NULL,
  user_id       INT NOT NULL,
  qty           INT NOT NULL DEFAULT 1,
  status        ENUM('in_approval','approved','declined','checked_out','returned','cancelled') NOT NULL DEFAULT 'in_approval',
  start_date    DATETIME NOT NULL,
  due_date      DATETIME NULL,
  auto_checkout TINYINT(1) NOT NULL DEFAULT 0,
  notes         VARCHAR(255) NULL,
  created_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_res_asset FOREIGN KEY (asset_id) REFERENCES assets(id) ON DELETE RESTRICT,
  CONSTRAINT fk_res_user  FOREIGN KEY (user_id)  REFERENCES users(id)  ON DELETE CASCADE,
  INDEX idx_res_asset_dates (asset_id, start_date, due_date),
  INDEX idx_res_user_status (user_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Login sessions are stored here (so a redeploy does not log everybody out)
CREATE TABLE IF NOT EXISTS sessions (
  session_id VARCHAR(128) COLLATE utf8mb4_bin NOT NULL,
  expires    INT(11) UNSIGNED NOT NULL,
  data       MEDIUMTEXT COLLATE utf8mb4_bin,
  PRIMARY KEY (session_id)
) ENGINE=InnoDB;