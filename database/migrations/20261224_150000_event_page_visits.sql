-- Anonymous visit counter for the public event page (Estadísticas › Visitas).
-- Aggregated counts only: one row per event + local day + source + campaign. No visitor id, IP,
-- user agent or any other personal data is stored. Additive only.

CREATE TABLE IF NOT EXISTS event_page_visits (
  event_id INT UNSIGNED NOT NULL,
  visit_date DATE NOT NULL COMMENT 'Calendar day in the event time zone',
  source VARCHAR(20) NOT NULL COMMENT 'facebook|instagram|whatsapp|google|tiktok|email|direct|triboo|other',
  campaign VARCHAR(80) NOT NULL DEFAULT '' COMMENT 'Sanitized utm_campaign; empty = none',
  visits INT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT 'First visit of this row',
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (event_id, visit_date, source, campaign),
  CONSTRAINT fk_event_page_visits_event FOREIGN KEY (event_id)
    REFERENCES events (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
