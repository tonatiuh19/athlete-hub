-- Contact runners see on their OXXO voucher, per event. NULL = Triboo's support address.
-- Additive only.
ALTER TABLE events
  ADD COLUMN IF NOT EXISTS support_email VARCHAR(255) DEFAULT NULL
  COMMENT 'Runner-facing contact (OXXO voucher); NULL = Triboo support';
