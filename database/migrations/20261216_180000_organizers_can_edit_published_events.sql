-- Per-organizer permission (super admins decide): edit PUBLISHED events live without
-- taking them offline. Off by default; enabled for México Imparable (organizer 13377965).
ALTER TABLE organizers
  ADD COLUMN can_edit_published_events TINYINT(1) NOT NULL DEFAULT 0
  COMMENT 'Super-admin gated: organizer may save edits on published events (stay published)'
  AFTER payout_rail;

UPDATE organizers SET can_edit_published_events = 1 WHERE id = 13377965;
