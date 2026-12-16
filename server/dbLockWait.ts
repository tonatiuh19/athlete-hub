import type { PoolConnection } from "mysql2/promise";

/**
 * Row-lock wait budget (seconds) for payment-finalize style transactions.
 *
 * TiDB's default pessimistic lock wait (`innodb_lock_wait_timeout` = 50s) is longer than the
 * Vercel function limit (30s): a request queued behind another one's row lock was killed before
 * it could ever fail cleanly. Finalize transactions hold no network calls, so a competing finalize
 * of the same payment commits in well under a second — a few seconds is plenty.
 */
export const FINALIZE_LOCK_WAIT_SECONDS = 6;

/** MySQL/TiDB lock-wait timeout (1205) or deadlock victim (1213). */
export function isLockContentionError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { code?: unknown; errno?: unknown };
  return (
    e.code === "ER_LOCK_WAIT_TIMEOUT" ||
    e.code === "ER_LOCK_DEADLOCK" ||
    e.errno === 1205 ||
    e.errno === 1213
  );
}

/**
 * Runs `fn` with a short session lock-wait timeout on a pooled connection and restores the server
 * default afterwards (the connection goes back to the pool).
 */
export async function withShortLockWait<T>(
  conn: PoolConnection,
  seconds: number,
  fn: () => Promise<T>,
): Promise<T> {
  const s = Math.max(1, Math.floor(seconds));
  await conn.query(`SET SESSION innodb_lock_wait_timeout = ${s}`);
  try {
    return await fn();
  } finally {
    await conn.query("SET SESSION innodb_lock_wait_timeout = DEFAULT").catch(() => undefined);
  }
}
