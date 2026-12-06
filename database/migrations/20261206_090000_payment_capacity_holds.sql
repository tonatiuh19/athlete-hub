-- Capacity holds for asynchronous payments (OXXO voucher / SPEI transfer).
-- A hold is created once Stripe issues the voucher / CLABE and reserves the spot until it
-- expires (voucher validity, 3 days) or the payment succeeds / fails. Checkout availability
-- counts confirmed registrations + active holds (excluding the athlete's own holds).
CREATE TABLE IF NOT EXISTS payment_capacity_holds (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  payment_id INT UNSIGNED NOT NULL,
  athlete_id INT UNSIGNED NOT NULL,
  event_category_id INT UNSIGNED NOT NULL,
  quantity INT UNSIGNED NOT NULL DEFAULT 1,
  expires_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_capacity_holds_payment_category (payment_id, event_category_id),
  KEY idx_capacity_holds_category_expires (event_category_id, expires_at),
  CONSTRAINT fk_capacity_holds_payment FOREIGN KEY (payment_id) REFERENCES payments (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
