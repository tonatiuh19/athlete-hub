-- Coupon batches (generate N unique codes sharing one configuration) and per-checkout
-- reservations so a limited code can't be used by two athletes at once.

CREATE TABLE IF NOT EXISTS discount_code_batches (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  event_id INT UNSIGNED NOT NULL,
  organizer_id INT UNSIGNED NOT NULL,
  name VARCHAR(120) NOT NULL,
  prefix VARCHAR(16) DEFAULT NULL COMMENT 'Optional code prefix, e.g. CORREDOR',
  quantity INT UNSIGNED NOT NULL,
  uses_per_code INT UNSIGNED DEFAULT NULL COMMENT 'NULL = unlimited uses per code',
  discount_type ENUM('percent','fixed_cents') NOT NULL DEFAULT 'percent',
  discount_value INT UNSIGNED NOT NULL,
  applies_to ENUM('registration','service_fee','total') NOT NULL DEFAULT 'registration',
  min_purchase_cents INT UNSIGNED DEFAULT NULL,
  valid_from DATETIME DEFAULT NULL COMMENT 'UTC',
  valid_until DATETIME DEFAULT NULL COMMENT 'UTC',
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_discount_batches_event (event_id),
  CONSTRAINT fk_discount_batches_event FOREIGN KEY (event_id) REFERENCES events (id) ON DELETE CASCADE,
  CONSTRAINT fk_discount_batches_organizer FOREIGN KEY (organizer_id) REFERENCES organizers (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- TiDB: one schema change per statement.
ALTER TABLE discount_codes
  ADD COLUMN batch_id INT UNSIGNED DEFAULT NULL COMMENT 'Set when generated as part of a coupon batch';
ALTER TABLE discount_codes ADD KEY idx_discount_codes_batch (batch_id);
ALTER TABLE discount_codes
  ADD CONSTRAINT fk_discount_codes_batch FOREIGN KEY (batch_id) REFERENCES discount_code_batches (id) ON DELETE CASCADE;

CREATE TABLE IF NOT EXISTS discount_code_reservations (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  discount_code_id INT UNSIGNED NOT NULL,
  payment_public_uuid CHAR(36) NOT NULL,
  athlete_id INT UNSIGNED NOT NULL,
  expires_at DATETIME NOT NULL COMMENT 'UTC; expired rows are ignored',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_discount_reservation_payment (payment_public_uuid),
  KEY idx_discount_reservation_code (discount_code_id, expires_at),
  CONSTRAINT fk_discount_reservation_code FOREIGN KEY (discount_code_id) REFERENCES discount_codes (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
