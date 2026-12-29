-- When the runner pressed Pay (checked by the server against the sales window). A price stage that
-- closes while the bank is still approving must not reject that payment. NULL = never pressed / older rows.
-- Additive only.
ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS pay_started_at DATETIME DEFAULT NULL
  COMMENT 'Runner pressed Pay while the price stage was open (UTC)';
