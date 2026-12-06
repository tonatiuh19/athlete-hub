-- Optional "Reglamento y lineamientos" tab on the public event page (rights, requirements,
-- rules). Rich HTML like events.description; NULL = tab hidden.
ALTER TABLE events
  ADD COLUMN rules_html MEDIUMTEXT NULL COMMENT 'Rules / requirements tab (rich HTML)' AFTER description;
