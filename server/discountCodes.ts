/**
 * Coupons: batch generation (N unique codes sharing one configuration), event-timezone
 * validity windows, and per-checkout reservations for limited codes.
 */
import crypto from "node:crypto";
import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { wallClockToUtc } from "../shared/checkInWindow.js";
import { DISCOUNT_USED_COUNT_SQL } from "./registrationCounts.js";

/** No 0/O/1/I/L — readable on printed vouchers. 31^8 ≈ 8.5e11 combinations. */
export const COUPON_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const COUPON_RANDOM_LENGTH = 8;
export const MAX_BATCH_QUANTITY = 5000;
/** How long applying a limited code holds one use for a card checkout. */
export const DISCOUNT_RESERVATION_MINUTES = 45;

export function sanitizeCouponPrefix(prefix: unknown): string | null {
  const p = String(prefix ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 16);
  return p || null;
}

export function generateCouponCode(prefix: string | null, length = COUPON_RANDOM_LENGTH): string {
  const bytes = crypto.randomBytes(length);
  let random = "";
  for (let i = 0; i < length; i++) random += COUPON_ALPHABET[bytes[i] % COUPON_ALPHABET.length];
  return prefix ? `${prefix}-${random}` : random;
}

/**
 * Organizer enters wall-clock date/time ("YYYY-MM-DDTHH:mm") meaning the event's timezone;
 * stored as UTC DATETIME (the pool runs at +00:00, checkout compares with NOW()).
 * Returns undefined when the field is absent, null to clear, or throws on invalid input.
 */
export function couponLocalToUtc(value: unknown, timeZone: string): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  const s = String(value).trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!m) throw new Error("Invalid date/time (expected YYYY-MM-DDTHH:mm)");
  const utc = wallClockToUtc(
    `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}:${m[6] ?? "00"}`,
    timeZone || "America/Mexico_City",
  );
  if (!utc) throw new Error("Invalid date/time for the event timezone");
  return utc.toISOString().slice(0, 19).replace("T", " ");
}

export function assertValidWindow(from: string | null | undefined, until: string | null | undefined): void {
  if (from && until && from >= until) throw new Error("Expiry must be after the start date");
}

// ── Reservations ─────────────────────────────────────────────────────────────

/**
 * Hold one use of a limited code for this checkout (idempotent per payment). Returns false when
 * confirmed uses + other active holds already reach max_uses. Unlimited codes always succeed.
 */
export async function reserveDiscountUse(
  pool: Pool,
  opts: { discountCodeId: number; paymentPublicUuid: string; athleteId: number; minutes?: number },
): Promise<boolean> {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[code]] = await conn.query<RowDataPacket[]>(
      `SELECT id, max_uses, ${DISCOUNT_USED_COUNT_SQL} AS used_count
       FROM discount_codes WHERE id = ? FOR UPDATE`,
      [opts.discountCodeId],
    );
    if (!code) {
      await conn.rollback();
      return false;
    }
    if (code.max_uses != null) {
      const [[held]] = await conn.query<RowDataPacket[]>(
        `SELECT COUNT(*) AS n FROM discount_code_reservations
         WHERE discount_code_id = ? AND expires_at > UTC_TIMESTAMP() AND payment_public_uuid <> ?`,
        [opts.discountCodeId, opts.paymentPublicUuid],
      );
      if (Number(code.used_count) + Number(held?.n ?? 0) >= Number(code.max_uses)) {
        await conn.rollback();
        return false;
      }
    }
    await conn.query(
      `INSERT INTO discount_code_reservations (discount_code_id, payment_public_uuid, athlete_id, expires_at)
       VALUES (?, ?, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? MINUTE))
       ON DUPLICATE KEY UPDATE discount_code_id = VALUES(discount_code_id), expires_at = VALUES(expires_at)`,
      [opts.discountCodeId, opts.paymentPublicUuid, opts.athleteId, opts.minutes ?? DISCOUNT_RESERVATION_MINUTES],
    );
    await conn.commit();
    return true;
  } catch (err) {
    await conn.rollback().catch(() => undefined);
    throw err;
  } finally {
    conn.release();
  }
}

export async function releaseDiscountReservation(
  db: Pool | PoolConnection,
  paymentPublicUuid: string,
): Promise<void> {
  await db.query(`DELETE FROM discount_code_reservations WHERE payment_public_uuid = ?`, [paymentPublicUuid]);
}

/** OXXO / SPEI voucher issued: keep the coupon held until the voucher expires. */
export async function extendDiscountReservation(
  db: Pool | PoolConnection,
  paymentPublicUuid: string,
  until: Date,
): Promise<void> {
  await db.query(
    `UPDATE discount_code_reservations SET expires_at = GREATEST(expires_at, ?) WHERE payment_public_uuid = ?`,
    [until.toISOString().slice(0, 19).replace("T", " "), paymentPublicUuid],
  );
}

/** Uses held by other athletes' in-flight checkouts (for the validation preview). */
export async function activeReservationsByOthers(
  pool: Pool,
  discountCodeId: number,
  athleteId: number | null,
): Promise<number> {
  const [[row]] = await pool.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS n FROM discount_code_reservations
     WHERE discount_code_id = ? AND expires_at > UTC_TIMESTAMP() AND athlete_id <> ?`,
    [discountCodeId, athleteId ?? 0],
  );
  return Number(row?.n ?? 0);
}

// ── Batches ──────────────────────────────────────────────────────────────────

export interface DiscountBatchInput {
  name: string;
  prefix: string | null;
  quantity: number;
  usesPerCode: number | null;
  discountType: "percent" | "fixed_cents";
  discountValue: number;
  appliesTo: "registration" | "service_fee" | "total";
  minPurchaseCents: number | null;
  validFrom: string | null;
  validUntil: string | null;
}

/** Parse + validate a batch request body (validity in the event timezone). */
export function parseDiscountBatchBody(body: Record<string, unknown>, timeZone: string): DiscountBatchInput {
  const name = String(body.name ?? "").trim().slice(0, 120);
  if (!name) throw new Error("Batch name is required");
  const quantity = Math.floor(Number(body.quantity));
  if (!Number.isFinite(quantity) || quantity < 1 || quantity > MAX_BATCH_QUANTITY) {
    throw new Error(`Quantity must be between 1 and ${MAX_BATCH_QUANTITY}`);
  }
  const usesRaw = body.uses_per_code;
  const usesPerCode =
    usesRaw === null || usesRaw === undefined || usesRaw === "" ? null : Math.floor(Number(usesRaw));
  if (usesPerCode != null && (!Number.isFinite(usesPerCode) || usesPerCode < 1 || usesPerCode > 100000)) {
    throw new Error("Uses per code must be a positive number");
  }
  const discountType = body.discount_type === "fixed_cents" ? "fixed_cents" : "percent";
  const discountValue = Math.round(Number(body.discount_value));
  if (!Number.isFinite(discountValue) || discountValue <= 0) throw new Error("Invalid discount value");
  if (discountType === "percent" && discountValue > 100) throw new Error("Percent discount cannot exceed 100");
  const at = String(body.applies_to ?? "registration");
  const appliesTo = (["registration", "service_fee", "total"].includes(at) ? at : "registration") as DiscountBatchInput["appliesTo"];
  const minRaw = body.min_purchase_cents;
  const minPurchaseCents = minRaw === null || minRaw === undefined || minRaw === "" ? null : Math.max(0, Math.round(Number(minRaw)));
  const validFrom = couponLocalToUtc(body.valid_from_local, timeZone) ?? null;
  const validUntil = couponLocalToUtc(body.valid_until_local, timeZone) ?? null;
  assertValidWindow(validFrom, validUntil);
  return {
    name,
    prefix: sanitizeCouponPrefix(body.prefix),
    quantity,
    usesPerCode,
    discountType,
    discountValue,
    appliesTo,
    minPurchaseCents,
    validFrom,
    validUntil,
  };
}

/** Creates the batch and N unique codes (retries collisions with existing codes of the event). */
export async function createDiscountBatch(
  pool: Pool,
  eventId: number,
  organizerId: number,
  input: DiscountBatchInput,
): Promise<number> {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [ins] = await conn.query<ResultSetHeader>(
      `INSERT INTO discount_code_batches (event_id, organizer_id, name, prefix, quantity, uses_per_code,
         discount_type, discount_value, applies_to, min_purchase_cents, valid_from, valid_until)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      [eventId, organizerId, input.name, input.prefix, input.quantity, input.usesPerCode, input.discountType,
        input.discountValue, input.appliesTo, input.minPurchaseCents, input.validFrom, input.validUntil],
    );
    const batchId = ins.insertId;
    let remaining = input.quantity;
    for (let attempt = 0; remaining > 0 && attempt < 10; attempt++) {
      const chunk = new Set<string>();
      while (chunk.size < Math.min(remaining, 500)) chunk.add(generateCouponCode(input.prefix));
      const rows = [...chunk].map((code) => [
        eventId, organizerId, code, input.name.slice(0, 255), input.discountType, input.discountValue,
        input.appliesTo, input.usesPerCode, input.minPurchaseCents, input.validFrom, input.validUntil, batchId,
      ]);
      const [r] = await conn.query<ResultSetHeader>(
        `INSERT IGNORE INTO discount_codes (event_id, organizer_id, code, description, discount_type, discount_value,
           applies_to, max_uses, min_purchase_cents, valid_from, valid_until, batch_id)
         VALUES ?`,
        [rows],
      );
      remaining -= r.affectedRows;
      if (r.affectedRows === rows.length) attempt = 0;
    }
    if (remaining > 0) throw new Error("Could not generate enough unique codes — try a different prefix");
    await conn.commit();
    return batchId;
  } catch (err) {
    await conn.rollback().catch(() => undefined);
    throw err;
  } finally {
    conn.release();
  }
}

export async function listDiscountBatches(pool: Pool, eventId: number): Promise<RowDataPacket[]> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT b.id, b.event_id, b.name, b.prefix, b.quantity, b.uses_per_code, b.discount_type, b.discount_value,
            b.applies_to, b.min_purchase_cents, b.valid_from, b.valid_until, b.is_active, b.created_at,
            (SELECT COUNT(*) FROM registrations r JOIN discount_codes dc ON dc.id = r.discount_code_id
              WHERE dc.batch_id = b.id AND r.status = 'confirmed' AND r.deleted_at IS NULL) AS redemptions,
            (SELECT COUNT(DISTINCT r.discount_code_id) FROM registrations r JOIN discount_codes dc ON dc.id = r.discount_code_id
              WHERE dc.batch_id = b.id AND r.status = 'confirmed' AND r.deleted_at IS NULL) AS codes_used
     FROM discount_code_batches b WHERE b.event_id = ? ORDER BY b.created_at DESC`,
    [eventId],
  );
  return rows;
}

export async function batchCodesCsv(pool: Pool, eventId: number, batchId: number): Promise<string | null> {
  const [[batch]] = await pool.query<RowDataPacket[]>(
    `SELECT id FROM discount_code_batches WHERE id = ? AND event_id = ? LIMIT 1`,
    [batchId, eventId],
  );
  if (!batch) return null;
  const [codes] = await pool.query<RowDataPacket[]>(
    `SELECT code, max_uses, ${DISCOUNT_USED_COUNT_SQL} AS used_count, is_active, valid_from, valid_until
     FROM discount_codes WHERE batch_id = ? ORDER BY id ASC`,
    [batchId],
  );
  const iso = (v: unknown) => (v ? new Date(`${String(v instanceof Date ? v.toISOString() : v).replace(" ", "T").replace(/Z?$/, "Z")}`).toISOString() : "");
  const lines = ["code,max_uses,used,active,valid_from_utc,valid_until_utc"];
  for (const c of codes) {
    lines.push([c.code, c.max_uses ?? "", c.used_count, Number(c.is_active) ? "yes" : "no", iso(c.valid_from), iso(c.valid_until)].join(","));
  }
  return `${lines.join("\n")}\n`;
}

/** Batch-level changes propagate to every code in the batch. */
export async function updateDiscountBatch(
  pool: Pool,
  eventId: number,
  batchId: number,
  body: Record<string, unknown>,
  timeZone: string,
): Promise<boolean> {
  const sets: string[] = [];
  const params: unknown[] = [];
  const codeSets: string[] = [];
  const codeParams: unknown[] = [];
  if (body.name !== undefined) {
    const name = String(body.name ?? "").trim().slice(0, 120);
    if (!name) throw new Error("Batch name is required");
    sets.push("name = ?");
    params.push(name);
  }
  if (body.is_active !== undefined) {
    sets.push("is_active = ?");
    params.push(body.is_active ? 1 : 0);
    codeSets.push("is_active = ?");
    codeParams.push(body.is_active ? 1 : 0);
  }
  const from = couponLocalToUtc(body.valid_from_local, timeZone);
  const until = couponLocalToUtc(body.valid_until_local, timeZone);
  if (from !== undefined) {
    sets.push("valid_from = ?");
    params.push(from);
    codeSets.push("valid_from = ?");
    codeParams.push(from);
  }
  if (until !== undefined) {
    sets.push("valid_until = ?");
    params.push(until);
    codeSets.push("valid_until = ?");
    codeParams.push(until);
  }
  if (!sets.length) throw new Error("No fields to update");
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[cur]] = await conn.query<RowDataPacket[]>(
      `SELECT valid_from, valid_until FROM discount_code_batches WHERE id = ? AND event_id = ? FOR UPDATE`,
      [batchId, eventId],
    );
    if (!cur) {
      await conn.rollback();
      return false;
    }
    const toStr = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 19).replace("T", " ") : v ? String(v) : null);
    assertValidWindow(from !== undefined ? from : toStr(cur.valid_from), until !== undefined ? until : toStr(cur.valid_until));
    await conn.query(`UPDATE discount_code_batches SET ${sets.join(", ")} WHERE id = ?`, [...params, batchId]);
    if (codeSets.length) {
      await conn.query(`UPDATE discount_codes SET ${codeSets.join(", ")} WHERE batch_id = ?`, [...codeParams, batchId]);
    }
    await conn.commit();
    return true;
  } catch (err) {
    await conn.rollback().catch(() => undefined);
    throw err;
  } finally {
    conn.release();
  }
}

/** Delete only when no code of the batch was ever redeemed (else deactivate). */
export async function deleteDiscountBatch(pool: Pool, eventId: number, batchId: number): Promise<"ok" | "not_found" | "in_use"> {
  const [[used]] = await pool.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS n FROM registrations r JOIN discount_codes dc ON dc.id = r.discount_code_id WHERE dc.batch_id = ?`,
    [batchId],
  );
  if (Number(used?.n ?? 0) > 0) return "in_use";
  const [r] = await pool.query<ResultSetHeader>(`DELETE FROM discount_code_batches WHERE id = ? AND event_id = ?`, [batchId, eventId]);
  return r.affectedRows ? "ok" : "not_found";
}
