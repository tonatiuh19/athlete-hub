-- Organizer marketing trackers per event (Meta Pixel + Conversions API, GA4, TikTok Pixel +
-- Events API, Google Ads conversion). Organizers paste IDs only (never scripts). Server tokens
-- are stored encrypted (AES-256-GCM, same helper as payout secrets) and are never returned by
-- the API. Additive only.

CREATE TABLE IF NOT EXISTS event_tracking_settings (
  event_id INT UNSIGNED NOT NULL,
  is_enabled TINYINT(1) NOT NULL DEFAULT 1 COMMENT 'Organizer on/off switch',
  meta_pixel_id VARCHAR(32) NULL,
  meta_capi_token_enc TEXT NULL COMMENT 'Encrypted Conversions API access token',
  meta_capi_token_last4 CHAR(4) NULL,
  ga4_measurement_id VARCHAR(32) NULL,
  tiktok_pixel_id VARCHAR(40) NULL,
  tiktok_access_token_enc TEXT NULL COMMENT 'Encrypted TikTok Events API access token',
  tiktok_access_token_last4 CHAR(4) NULL,
  google_ads_conversion_id VARCHAR(32) NULL COMMENT 'AW-XXXXXXXXX',
  google_ads_conversion_label VARCHAR(64) NULL,
  admin_disabled TINYINT(1) NOT NULL DEFAULT 0 COMMENT 'Triboo admin kill switch (organizer cannot override)',
  admin_disabled_reason VARCHAR(255) NULL,
  updated_by_staff_id INT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (event_id),
  CONSTRAINT fk_event_tracking_settings_event FOREIGN KEY (event_id)
    REFERENCES events (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Browser ad identifiers captured at checkout (cookie IDs only; no name/email/phone) and the
-- server-side Purchase send status per provider. One row per payment + provider (idempotent:
-- confirm and webhook may both finalize the same payment).
CREATE TABLE IF NOT EXISTS payment_tracking_contexts (
  payment_id INT UNSIGNED NOT NULL,
  event_id INT UNSIGNED NOT NULL,
  fbp VARCHAR(255) NULL,
  fbc VARCHAR(255) NULL,
  ttp VARCHAR(255) NULL,
  ttclid VARCHAR(255) NULL,
  user_agent VARCHAR(512) NULL,
  page_url VARCHAR(1024) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (payment_id),
  KEY idx_payment_tracking_contexts_event (event_id),
  CONSTRAINT fk_payment_tracking_contexts_payment FOREIGN KEY (payment_id)
    REFERENCES payments (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS payment_conversion_sends (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  payment_id INT UNSIGNED NOT NULL,
  provider ENUM('meta','tiktok') NOT NULL,
  status ENUM('sending','sent','failed','dry_run') NOT NULL DEFAULT 'sending',
  attempts TINYINT UNSIGNED NOT NULL DEFAULT 1,
  event_id_sent VARCHAR(64) NULL COMMENT 'Dedup id shared with the browser event',
  error_message VARCHAR(500) NULL,
  sent_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_payment_conversion_sends (payment_id, provider),
  CONSTRAINT fk_payment_conversion_sends_payment FOREIGN KEY (payment_id)
    REFERENCES payments (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
