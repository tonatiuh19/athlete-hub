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
