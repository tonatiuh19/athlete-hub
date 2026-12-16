-- Organizers/admins can now edit registration answers after purchase (staff "Editar respuestas").
-- Track when an answer was last changed; NULL = never edited since checkout. Additive only.
ALTER TABLE registration_field_values
  ADD COLUMN updated_at DATETIME NULL DEFAULT NULL AFTER created_at;
