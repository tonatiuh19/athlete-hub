-- Fee plans (v2 commission model): Triboo 3.5% + MX$10 per participant + independent IVA,
-- plus processor (Stripe / Mercado Pago) fees shown and grossed-up per payment method.
--
-- Plans are immutable once used: staff "edits" create a new version (supersedes_plan_id).
-- events.fee_plan_id NULL = legacy IVA-included percentage model (11% Stripe / 13% MP),
-- so every existing event keeps pricing exactly as before.

CREATE TABLE IF NOT EXISTS fee_plans (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  code VARCHAR(64) NOT NULL COMMENT 'Stable family code, e.g. v2_2026',
  version INT UNSIGNED NOT NULL DEFAULT 1,
  name VARCHAR(120) NOT NULL,
  triboo_percent DECIMAL(6,3) NOT NULL COMMENT 'Triboo commission %, before IVA',
  triboo_fixed_cents INT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'Fixed Triboo fee per participant, before IVA',
  iva_rate DECIMAL(5,4) NOT NULL DEFAULT 0.1600 COMMENT 'IVA applied on Triboo and processor fees',
  processor_rates_json JSON NOT NULL COMMENT '{stripe|mercadopago: {card|oxxo|spei: {percent, fixedCents}}} before IVA',
  is_default TINYINT(1) NOT NULL DEFAULT 0 COMMENT '1 = assigned to newly created events without an organizer plan',
  supersedes_plan_id INT UNSIGNED DEFAULT NULL COMMENT 'Previous version this plan replaces',
  archived_at DATETIME DEFAULT NULL,
  created_by_admin_id INT UNSIGNED DEFAULT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_fee_plans_code_version (code, version),
  KEY idx_fee_plans_default (is_default)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO fee_plans (code, version, name, triboo_percent, triboo_fixed_cents, iva_rate, processor_rates_json, is_default)
SELECT 'v2_2026', 1, 'Triboo 2026', 3.500, 1000, 0.1600,
  JSON_OBJECT(
    'stripe', JSON_OBJECT(
      'card', JSON_OBJECT('percent', 3.6, 'fixedCents', 300),
      'oxxo', JSON_OBJECT('percent', 4, 'fixedCents', 300),
      'spei', JSON_OBJECT('percent', 0, 'fixedCents', 700)
    ),
    'mercadopago', JSON_OBJECT(
      'card', JSON_OBJECT('percent', 3.49, 'fixedCents', 400),
      'oxxo', JSON_OBJECT('percent', 3.79, 'fixedCents', 400),
      'spei', JSON_OBJECT('percent', 3.49, 'fixedCents', 400)
    )
  ),
  1
WHERE NOT EXISTS (SELECT 1 FROM fee_plans WHERE code = 'v2_2026' AND version = 1);

ALTER TABLE organizers
  ADD COLUMN fee_plan_id INT UNSIGNED DEFAULT NULL COMMENT 'Custom plan for this organizer''s new events; NULL = platform default';

ALTER TABLE events
  ADD COLUMN fee_plan_id INT UNSIGNED DEFAULT NULL COMMENT 'NULL = legacy percentage model (service_fee_percent)',
  ADD COLUMN enabled_payment_methods JSON DEFAULT NULL COMMENT 'Array of card|oxxo|spei; card always on; NULL = card only';

ALTER TABLE payments
  ADD COLUMN fee_plan_id INT UNSIGNED DEFAULT NULL COMMENT 'Fee plan snapshot at checkout; NULL = legacy',
  ADD COLUMN payment_method_type VARCHAR(20) DEFAULT NULL COMMENT 'card|oxxo|spei used for fee pricing',
  ADD COLUMN triboo_fee_cents INT UNSIGNED DEFAULT NULL COMMENT 'v2: Triboo commission before IVA',
  ADD COLUMN triboo_fee_iva_cents INT UNSIGNED DEFAULT NULL COMMENT 'v2: IVA on Triboo commission',
  ADD COLUMN processor_fee_cents INT UNSIGNED DEFAULT NULL COMMENT 'v2: expected processor fee before IVA',
  ADD COLUMN processor_fee_iva_cents INT UNSIGNED DEFAULT NULL COMMENT 'v2: IVA on processor fee',
  ADD COLUMN processor_fee_actual_cents INT DEFAULT NULL COMMENT 'Actual processor fee reported by provider (reconciliation)';
