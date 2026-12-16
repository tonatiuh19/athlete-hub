-- Festival-style price tiers: categories sharing a price_group are stages of one ticket
-- (e.g. "6K · Preventa" → "6K · Regular" → "6K · Extemporánea"). Athletes see one card per
-- group (the current tier). NULL = ungrouped = unchanged behavior for every existing event.
ALTER TABLE event_categories
  ADD COLUMN price_group VARCHAR(60) NULL DEFAULT NULL AFTER sort_order;

-- One-time backfill, deliberately narrow so live events are untouched: only categories named
-- "<group> · <tier>" that have their own registration window AND at least one sibling with the
-- same prefix (also windowed) in the same event. Today that matches only Raíces del Sol 2027.
UPDATE event_categories c
JOIN (
  SELECT event_id, TRIM(SUBSTRING_INDEX(name, ' · ', 1)) AS grp
  FROM event_categories
  WHERE name LIKE '% · %'
    AND (registration_opens_at IS NOT NULL OR registration_closes_at IS NOT NULL)
  GROUP BY event_id, TRIM(SUBSTRING_INDEX(name, ' · ', 1))
  HAVING COUNT(*) >= 2
) g ON g.event_id = c.event_id AND g.grp = TRIM(SUBSTRING_INDEX(c.name, ' · ', 1))
SET c.price_group = LEFT(g.grp, 60)
WHERE c.name LIKE '% · %'
  AND (c.registration_opens_at IS NOT NULL OR c.registration_closes_at IS NOT NULL);
