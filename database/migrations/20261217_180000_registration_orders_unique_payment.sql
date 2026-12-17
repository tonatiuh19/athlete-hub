-- One payment pays for exactly one group order, enforced by the database.
-- On 2026-12-17 a checkout re-pointed an already-paid payment at a second group and finalize
-- confirmed that second order with no new charge (order 333251, since cancelled and unlinked).
-- The app now refuses this in checkout and finalize; this key makes it impossible even if a
-- future code path or a race slips past those checks. NULL payment_id (unlinked/cancelled
-- orders) stays allowed any number of times.
-- Pre-check on prod 2026-12-17: 0 payment_id values shared by more than one order.

ALTER TABLE registration_orders
  ADD UNIQUE KEY uk_registration_orders_payment (payment_id);

-- The unique key also serves the payment FK, so the old plain index is redundant.
ALTER TABLE registration_orders
  DROP INDEX idx_registration_orders_payment;
