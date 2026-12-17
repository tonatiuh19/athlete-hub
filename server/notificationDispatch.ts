import { createHash } from "crypto";
import type { Pool } from "mysql2/promise";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { FINALIZE_LOCK_WAIT_SECONDS, withShortLockWait } from "./dbLockWait.js";

/**
 * A 'pending' row older than this is an attempt whose request died mid-send (e.g. a Vercel
 * timeout): it no longer blocks a new attempt.
 */
export const STALE_PENDING_NOTIFICATION_MINUTES = 10;

export type NotificationClaim =
  | { claimed: true; queueId: number }
  | { claimed: false; reason: "already_sent" | "owner_missing" };

/**
 * Atomically reserves "send email `type` for `keyField = keyValue`" in notification_queue so
 * concurrent callers (client confirm + Stripe webhook + retries) send it exactly once.
 *
 * TiDB has no gap locks, so "SELECT … FOR UPDATE where no row exists" does not serialize: the
 * owning row (registration / order) is locked instead via `lockSql`. Inside that lock: abandoned
 * 'pending' attempts are marked failed, an existing sent/pending row skips, otherwise a 'pending'
 * placeholder is inserted (subject/body filled in by the caller before sending).
 * `force` (staff resend) skips the dedupe but still records its own row.
 */
export async function claimNotificationDispatch(
  pool: Pool,
  opts: {
    lockSql: string;
    lockParams: unknown[];
    type: string;
    keyField: string;
    keyValue: number;
    recipientType: "athlete" | "organizer_member" | "admin";
    recipientId: number;
    toAddress: string;
    payload: Record<string, unknown>;
    force?: boolean;
  },
): Promise<NotificationClaim> {
  if (!/^[a-z_]+$/.test(opts.keyField)) {
    throw new Error(`Invalid notification key field: ${opts.keyField}`);
  }
  const match = `channel = 'email'
       AND JSON_UNQUOTE(JSON_EXTRACT(payload_json, '$.type')) = ?
       AND JSON_UNQUOTE(JSON_EXTRACT(payload_json, '$.${opts.keyField}')) = ?`;
  const matchParams = [opts.type, String(opts.keyValue)];

  const conn = await pool.getConnection();
  try {
    return await withShortLockWait(conn, FINALIZE_LOCK_WAIT_SECONDS, async () => {
      await conn.beginTransaction();
      try {
        const [owner] = await conn.query<RowDataPacket[]>(opts.lockSql, opts.lockParams);
        if (owner.length === 0) {
          await conn.rollback();
          return { claimed: false, reason: "owner_missing" } as const;
        }
        if (!opts.force) {
          await conn.query<ResultSetHeader>(
            `UPDATE notification_queue
             SET status = 'failed', error_message = 'abandoned pending attempt (request did not finish)'
             WHERE ${match} AND status = 'pending'
               AND created_at < NOW() - INTERVAL ${STALE_PENDING_NOTIFICATION_MINUTES} MINUTE`,
            matchParams,
          );
          // Locking (current) read: a plain SELECT reads this transaction's start snapshot on
          // TiDB, taken BEFORE the owner lock was granted — it misses the row a concurrent
          // claimer just committed and both would send.
          const [existing] = await conn.query<RowDataPacket[]>(
            `SELECT id FROM notification_queue
             WHERE ${match} AND status IN ('sent', 'pending')
             FOR UPDATE`,
            matchParams,
          );
          if (existing.length > 0) {
            await conn.rollback();
            return { claimed: false, reason: "already_sent" } as const;
          }
        }
        const [ins] = await conn.query<ResultSetHeader>(
          `INSERT INTO notification_queue (
             recipient_type, recipient_id, channel, to_address, subject, body, status, payload_json
           ) VALUES (?, ?, 'email', ?, NULL, '', 'pending', ?)`,
          [
            opts.recipientType,
            opts.recipientId,
            opts.toAddress,
            JSON.stringify({ ...opts.payload, type: opts.type, [opts.keyField]: opts.keyValue }),
          ],
        );
        await conn.commit();
        return { claimed: true, queueId: Number(ins.insertId) } as const;
      } catch (err) {
        await conn.rollback().catch(() => undefined);
        throw err;
      }
    });
  } finally {
    conn.release();
  }
}

/** Staff "resend confirmation": at most one attempt per registration in this window. */
export const RESEND_CONFIRMATION_WINDOW_SECONDS = 60;

/**
 * Seconds until another `type` email for `keyField = keyValue` may be queued (0 = allowed now).
 * Backed by notification_queue so the limit holds across serverless instances.
 */
export async function secondsUntilNotificationAllowed(
  pool: Pool,
  opts: { type: string; keyField: string; keyValue: number; windowSeconds: number },
): Promise<number> {
  if (!/^[a-z_]+$/.test(opts.keyField)) {
    throw new Error(`Invalid notification key field: ${opts.keyField}`);
  }
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT TIMESTAMPDIFF(SECOND, MAX(created_at), NOW()) AS age_s
     FROM notification_queue
     WHERE channel = 'email'
       AND JSON_UNQUOTE(JSON_EXTRACT(payload_json, '$.type')) = ?
       AND JSON_UNQUOTE(JSON_EXTRACT(payload_json, '$.${opts.keyField}')) = ?
       AND status IN ('pending', 'sent')
       AND created_at > NOW() - INTERVAL ${Math.floor(opts.windowSeconds)} SECOND`,
    [opts.type, String(opts.keyValue)],
  );
  const age = rows[0]?.age_s;
  if (age == null) return 0;
  return Math.max(1, Math.floor(opts.windowSeconds) - Number(age));
}

// ── Batch fan-out (event change notices to hundreds of registrants) ─────────────────────────────

export interface QueuedEmail {
  recipientType: "athlete" | "organizer_member" | "admin";
  recipientId: number;
  toAddress: string;
  subject: string;
  html: string;
  text: string;
  /** Must carry `type` and the dedupe key fields (`keyField` / `subKeyField`). */
  payload: Record<string, unknown> & { type: string };
}

/** Rows per INSERT: bodies are full HTML (~15 KB) — keep statements well under max_allowed_packet. */
const ENQUEUE_CHUNK = 50;

/**
 * Queues many emails at once (plain INSERTs, no transaction, no row locks): each row is unique by
 * (`payload.type`, `payload[keyField]`, `payload[subKeyField]`), rows already queued for that key
 * are skipped, so a retried request never doubles the fan-out. Delivery is done by
 * {@link drainQueuedEmails} (in-request with a time budget, then the cron).
 */
export async function enqueueEmailBatch(
  pool: Pool,
  opts: {
    type: string;
    keyField: string;
    keyValue: number | string;
    subKeyField: string;
    emails: QueuedEmail[];
    /** Only rows queued within this window count as duplicates (default: forever). */
    dedupeWindowMinutes?: number;
  },
): Promise<number> {
  for (const f of [opts.keyField, opts.subKeyField]) {
    if (!/^[a-z_]+$/.test(f)) throw new Error(`Invalid notification key field: ${f}`);
  }
  if (opts.emails.length === 0) return 0;
  const [existing] = await pool.query<RowDataPacket[]>(
    `SELECT JSON_UNQUOTE(JSON_EXTRACT(payload_json, '$.${opts.subKeyField}')) AS sub
     FROM notification_queue
     WHERE channel = 'email'
       AND JSON_UNQUOTE(JSON_EXTRACT(payload_json, '$.type')) = ?
       AND JSON_UNQUOTE(JSON_EXTRACT(payload_json, '$.${opts.keyField}')) = ?
       ${opts.dedupeWindowMinutes ? "AND created_at >= NOW() - INTERVAL ? MINUTE" : ""}`,
    opts.dedupeWindowMinutes
      ? [opts.type, String(opts.keyValue), opts.dedupeWindowMinutes]
      : [opts.type, String(opts.keyValue)],
  );
  const seen = new Set(existing.map((r) => String(r.sub)));
  const fresh = opts.emails.filter((e) => !seen.has(String(e.payload[opts.subKeyField])));
  for (let i = 0; i < fresh.length; i += ENQUEUE_CHUNK) {
    const chunk = fresh.slice(i, i + ENQUEUE_CHUNK);
    await pool.query<ResultSetHeader>(
      `INSERT INTO notification_queue (
         recipient_type, recipient_id, channel, to_address, subject, body, status, payload_json
       ) VALUES ${chunk.map(() => "(?, ?, 'email', ?, ?, ?, 'pending', ?)").join(", ")}`,
      chunk.flatMap((e) => [
        e.recipientType,
        e.recipientId,
        e.toAddress,
        e.subject.slice(0, 500),
        e.html,
        JSON.stringify({ ...e.payload, text: e.text, [opts.keyField]: opts.keyValue }),
      ]),
    );
  }
  return fresh.length;
}

/** A claimed row is leased for this long; a crashed sender's rows become due again after it. */
export const QUEUE_LEASE_MINUTES = 10;
const MAX_QUEUE_ATTEMPTS = 3;

export type BatchSender = (
  emails: Array<{ to: string; subject: string; html: string; text?: string }>,
  opts?: { idempotencyKey?: string },
) => Promise<Array<{ ok: boolean; error?: string }>>;

/**
 * Provider idempotency key for one batch: derived from the exact queue rows in it. A retry of
 * the same rows (timeout after the provider accepted, crash before rows were marked sent,
 * lease expiry) reuses the key, so the provider delivers once. A different set of rows gets a
 * different key, so the provider never rejects it as a mismatched replay.
 */
export function queueBatchIdempotencyKey(rowIds: Array<number | string>): string {
  const ids = rowIds.map((id) => Number(id)).sort((a, b) => a - b);
  return `nq-${createHash("sha256").update(ids.join(",")).digest("hex").slice(0, 32)}`;
}

/**
 * Sends due 'pending' rows of the given types. Each row is claimed with a single conditional
 * UPDATE (a lease on scheduled_for) — atomic without a transaction, so the in-request drain and
 * the cron never send the same row twice. Stops at `budgetMs` (Vercel 30 s limit) — the rest
 * stays queued for the next drain.
 */
export async function drainQueuedEmails(
  pool: Pool,
  send: BatchSender,
  opts: { types: string[]; budgetMs: number; batchSize?: number; maxRows?: number },
): Promise<{ sent: number; failed: number; remaining: boolean }> {
  const started = Date.now();
  const batchSize = Math.min(Math.max(opts.batchSize ?? 50, 1), 100);
  const maxRows = opts.maxRows ?? 1000;
  let sent = 0;
  let failed = 0;
  let processed = 0;
  const typePlaceholders = opts.types.map(() => "?").join(", ");
  while (Date.now() - started < opts.budgetMs && processed < maxRows) {
    let [due] = await pool.query<RowDataPacket[]>(
      `SELECT id, JSON_UNQUOTE(JSON_EXTRACT(payload_json, '$.batch_key')) AS batch_key
       FROM notification_queue
       WHERE status = 'pending' AND channel = 'email' AND scheduled_for <= NOW()
         AND JSON_UNQUOTE(JSON_EXTRACT(payload_json, '$.type')) IN (${typePlaceholders})
       ORDER BY id ASC LIMIT ${batchSize}`,
      opts.types,
    );
    if (due.length === 0) return { sent, failed, remaining: false };
    // A previously attempted batch is retried as the SAME set of rows (same provider key).
    const retryKey = due.find((r) => r.batch_key && r.batch_key !== "null")?.batch_key as
      | string
      | undefined;
    if (retryKey) {
      const [sameBatch] = await pool.query<RowDataPacket[]>(
        `SELECT id, JSON_UNQUOTE(JSON_EXTRACT(payload_json, '$.batch_key')) AS batch_key
         FROM notification_queue
         WHERE status = 'pending' AND channel = 'email' AND scheduled_for <= NOW()
           AND JSON_UNQUOTE(JSON_EXTRACT(payload_json, '$.batch_key')) = ?
         ORDER BY id ASC LIMIT 100`,
        [retryKey],
      );
      if (sameBatch.length > 0) due = sameBatch;
    }
    const claimed: RowDataPacket[] = [];
    for (const row of due) {
      const [upd] = await pool.query<ResultSetHeader>(
        `UPDATE notification_queue SET scheduled_for = NOW() + INTERVAL ${QUEUE_LEASE_MINUTES} MINUTE
         WHERE id = ? AND status = 'pending' AND scheduled_for <= NOW()`,
        [row.id],
      );
      if (upd.affectedRows === 1) claimed.push(row);
    }
    processed += due.length;
    if (claimed.length === 0) continue;
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT id, to_address, subject, body, payload_json FROM notification_queue
       WHERE id IN (${claimed.map(() => "?").join(", ")})`,
      claimed.map((r) => r.id),
    );
    const payloadOf = (r: RowDataPacket): Record<string, unknown> => {
      const raw = r.payload_json;
      if (raw && typeof raw === "object") return raw as Record<string, unknown>;
      try {
        return JSON.parse(String(raw ?? "{}")) as Record<string, unknown>;
      } catch {
        return {};
      }
    };
    // Stable order + persisted key BEFORE sending: if we die after the provider accepted,
    // the retry rebuilds this exact batch and the provider dedupes it.
    rows.sort((a, b) => Number(a.id) - Number(b.id));
    const batchKey = queueBatchIdempotencyKey(rows.map((r) => r.id));
    await pool.query<ResultSetHeader>(
      `UPDATE notification_queue
       SET payload_json = JSON_SET(COALESCE(payload_json, JSON_OBJECT()), '$.batch_key', ?)
       WHERE id IN (${rows.map(() => "?").join(", ")})`,
      [batchKey, ...rows.map((r) => r.id)],
    );
    let results: Array<{ ok: boolean; error?: string }>;
    try {
      results = await send(
        rows.map((r) => ({
          to: String(r.to_address),
          subject: String(r.subject ?? ""),
          html: String(r.body ?? ""),
          text: typeof payloadOf(r).text === "string" ? String(payloadOf(r).text) : undefined,
        })),
        { idempotencyKey: batchKey },
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      results = rows.map(() => ({ ok: false, error: message }));
    }
    for (const [i, r] of rows.entries()) {
      const result = results[i] ?? { ok: false, error: "no result" };
      if (result.ok) {
        sent += 1;
        await pool.query<ResultSetHeader>(
          `UPDATE notification_queue SET status = 'sent', sent_at = NOW(), error_message = NULL WHERE id = ?`,
          [r.id],
        );
        continue;
      }
      const attempts = Number(payloadOf(r).attempts ?? 0) + 1;
      const final = attempts >= MAX_QUEUE_ATTEMPTS;
      if (final) failed += 1;
      await pool.query<ResultSetHeader>(
        `UPDATE notification_queue
         SET status = ?, error_message = ?, scheduled_for = NOW() + INTERVAL 5 MINUTE,
             payload_json = JSON_SET(COALESCE(payload_json, JSON_OBJECT()), '$.attempts', ?)
         WHERE id = ?`,
        [final ? "failed" : "pending", String(result.error ?? "send failed").slice(0, 2000), attempts, r.id],
      );
    }
  }
  return { sent, failed, remaining: true };
}
