-- Event notices (Comunicación) move from Resend broadcasts/contacts (needs a full-access key)
-- to Resend batch sends (works with the send-only key). Triboo now owns:
--   * the per-broadcast recipient snapshot + progress (resumable, never double-sends),
--   * per-organizer unsubscribes (one-click link + List-Unsubscribe header),
--   * a server-side "not marketing" attestation and idempotent create.
-- Additive only: existing columns/rows keep working.

CREATE TABLE IF NOT EXISTS event_broadcast_recipients (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  broadcast_id INT UNSIGNED NOT NULL,
  email VARCHAR(255) NOT NULL,
  first_name VARCHAR(100) NULL,
  status ENUM('pending','sent','failed','skipped') NOT NULL DEFAULT 'pending',
  error_message VARCHAR(255) NULL,
  sent_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_broadcast_recipient_email (broadcast_id, email),
  KEY idx_broadcast_recipient_status (broadcast_id, status, id),
  CONSTRAINT fk_broadcast_recipients_broadcast FOREIGN KEY (broadcast_id)
    REFERENCES event_broadcasts (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS event_broadcast_unsubscribes (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  organizer_id INT UNSIGNED NOT NULL,
  email VARCHAR(255) NOT NULL,
  event_id INT UNSIGNED NULL COMMENT 'Event whose notice carried the unsubscribe link',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_broadcast_unsub_org_email (organizer_id, email),
  KEY idx_broadcast_unsub_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE event_broadcasts
  MODIFY COLUMN status ENUM('draft','scheduled','sending','sent','failed','cancelled')
    COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'draft';

ALTER TABLE event_broadcasts
  ADD COLUMN idempotency_key VARCHAR(64) NULL AFTER public_uuid;

ALTER TABLE event_broadcasts
  ADD COLUMN reply_to VARCHAR(255) NULL AFTER from_display;

ALTER TABLE event_broadcasts
  ADD COLUMN preheader VARCHAR(500) NULL AFTER subject;

ALTER TABLE event_broadcasts
  ADD COLUMN title VARCHAR(500) NULL AFTER preheader;

ALTER TABLE event_broadcasts
  ADD COLUMN sent_count INT UNSIGNED NOT NULL DEFAULT 0 AFTER recipient_count;

ALTER TABLE event_broadcasts
  ADD COLUMN failed_count INT UNSIGNED NOT NULL DEFAULT 0 AFTER sent_count;

ALTER TABLE event_broadcasts
  ADD COLUMN skipped_unsubscribed INT UNSIGNED NOT NULL DEFAULT 0 AFTER failed_count;

ALTER TABLE event_broadcasts
  ADD COLUMN send_attempts INT UNSIGNED NOT NULL DEFAULT 0 AFTER skipped_unsubscribed;

ALTER TABLE event_broadcasts
  ADD COLUMN lock_until DATETIME NULL AFTER send_attempts;

ALTER TABLE event_broadcasts
  ADD COLUMN not_marketing_confirmed_at DATETIME NULL AFTER lock_until;

ALTER TABLE event_broadcasts
  ADD UNIQUE KEY uk_event_broadcasts_idempotency (event_id, idempotency_key);
