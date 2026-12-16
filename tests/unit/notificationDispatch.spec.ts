import type { Pool, PoolConnection } from "mysql2/promise";
import { describe, expect, it, vi } from "vitest";
import {
  FINALIZE_LOCK_WAIT_SECONDS,
  isLockContentionError,
  withShortLockWait,
} from "../../server/dbLockWait.js";
import {
  STALE_PENDING_NOTIFICATION_MINUTES,
  claimNotificationDispatch,
} from "../../server/notificationDispatch.js";

type QueueRow = { id: number; status: string; key: string; ageMinutes: number };

/**
 * In-memory notification_queue + one owner row. The owner-row lock is a real async mutex so two
 * concurrent claims serialize the way TiDB's FOR UPDATE makes them.
 */
function memoryPool(opts: { ownerExists?: boolean; rows?: QueueRow[] } = {}) {
  const rows: QueueRow[] = opts.rows ?? [];
  const log: string[] = [];
  let lockTail: Promise<void> = Promise.resolve();
  let nextId = 100;

  const getConnection = async () => {
    let unlock: (() => void) | null = null;
    const releaseLock = () => {
      unlock?.();
      unlock = null;
    };
    const conn = {
      query: vi.fn(async (sql: string, params: unknown[] = []) => {
        const q = sql.replace(/\s+/g, " ").trim();
        log.push(q.slice(0, 60));
        if (q.startsWith("SET SESSION innodb_lock_wait_timeout")) return [{}, []];
        if (q.includes("FROM registrations") && q.includes("FOR UPDATE")) {
          const prev = lockTail;
          let done!: () => void;
          lockTail = new Promise<void>((r) => (done = r));
          await prev;
          unlock = done;
          return [opts.ownerExists === false ? [] : [{ id: 1 }], []];
        }
        const key = String(params[1]);
        if (q.startsWith("UPDATE notification_queue")) {
          let n = 0;
          for (const r of rows) {
            if (r.key === key && r.status === "pending" && r.ageMinutes > STALE_PENDING_NOTIFICATION_MINUTES) {
              r.status = "failed";
              n++;
            }
          }
          return [{ affectedRows: n }, []];
        }
        if (q.startsWith("SELECT id FROM notification_queue")) {
          return [rows.filter((r) => r.key === key && ["sent", "pending"].includes(r.status)), []];
        }
        if (q.startsWith("INSERT INTO notification_queue")) {
          const payload = JSON.parse(String(params[3]));
          const id = nextId++;
          rows.push({ id, status: "pending", key: String(payload.registration_id), ageMinutes: 0 });
          return [{ insertId: id, affectedRows: 1 }, []];
        }
        throw new Error(`unexpected SQL: ${q}`);
      }),
      beginTransaction: vi.fn(async () => undefined),
      commit: vi.fn(async () => releaseLock()),
      rollback: vi.fn(async () => releaseLock()),
      release: vi.fn(),
    };
    return conn as unknown as PoolConnection;
  };
  return { pool: { getConnection } as unknown as Pool, rows, log };
}

const claimFor = (pool: Pool, force = false) =>
  claimNotificationDispatch(pool, {
    lockSql: "SELECT id FROM registrations WHERE id = ? FOR UPDATE",
    lockParams: [42],
    type: "registration_confirmed",
    keyField: "registration_id",
    keyValue: 42,
    recipientType: "athlete",
    recipientId: 7,
    toAddress: "a@test.local",
    payload: { registration_number: "R-1" },
    force,
  });

describe("claimNotificationDispatch (exactly-once confirmation email)", () => {
  it("claims the first send and inserts a pending row", async () => {
    const { pool, rows } = memoryPool();
    const claim = await claimFor(pool);
    expect(claim).toEqual({ claimed: true, queueId: 100 });
    expect(rows).toHaveLength(1);
  });

  it("concurrent confirm + webhook: only one claim wins", async () => {
    const { pool, rows } = memoryPool();
    const results = await Promise.all([claimFor(pool), claimFor(pool), claimFor(pool)]);
    expect(results.filter((r) => r.claimed)).toHaveLength(1);
    expect(results.filter((r) => !r.claimed)).toEqual([
      { claimed: false, reason: "already_sent" },
      { claimed: false, reason: "already_sent" },
    ]);
    expect(rows).toHaveLength(1);
  });

  it("skips when already sent, but force (staff resend) records a new attempt", async () => {
    const { pool, rows } = memoryPool({ rows: [{ id: 1, status: "sent", key: "42", ageMinutes: 60 }] });
    expect(await claimFor(pool)).toEqual({ claimed: false, reason: "already_sent" });
    expect((await claimFor(pool, true)).claimed).toBe(true);
    expect(rows).toHaveLength(2);
  });

  it("an abandoned pending attempt (request killed mid-send) no longer blocks a retry", async () => {
    const { pool, rows } = memoryPool({
      rows: [{ id: 1, status: "pending", key: "42", ageMinutes: STALE_PENDING_NOTIFICATION_MINUTES + 5 }],
    });
    expect((await claimFor(pool)).claimed).toBe(true);
    expect(rows.map((r) => r.status)).toEqual(["failed", "pending"]);
  });

  it("a recent pending attempt still blocks (it may be sending right now)", async () => {
    const { pool } = memoryPool({ rows: [{ id: 1, status: "pending", key: "42", ageMinutes: 1 }] });
    expect(await claimFor(pool)).toEqual({ claimed: false, reason: "already_sent" });
  });

  it("does nothing when the registration is gone / not confirmed", async () => {
    const { pool, rows } = memoryPool({ ownerExists: false });
    expect(await claimFor(pool)).toEqual({ claimed: false, reason: "owner_missing" });
    expect(rows).toHaveLength(0);
  });

  it("runs under the short lock wait and restores the session default", async () => {
    const { pool, log } = memoryPool();
    await claimFor(pool);
    expect(log[0]).toBe(`SET SESSION innodb_lock_wait_timeout = ${FINALIZE_LOCK_WAIT_SECONDS}`);
    expect(log[log.length - 1]).toBe("SET SESSION innodb_lock_wait_timeout = DEFAULT");
  });
});

describe("finalize lock helpers", () => {
  it("keeps lock waits well under the 30s Vercel limit", () => {
    expect(FINALIZE_LOCK_WAIT_SECONDS).toBeGreaterThan(0);
    // Two attempts (initial + one retry) must still fit comfortably in 30s.
    expect(FINALIZE_LOCK_WAIT_SECONDS * 2).toBeLessThan(20);
  });

  it("recognises lock-wait timeouts and deadlocks", () => {
    expect(isLockContentionError({ code: "ER_LOCK_WAIT_TIMEOUT", errno: 1205 })).toBe(true);
    expect(isLockContentionError({ errno: 1205 })).toBe(true);
    expect(isLockContentionError({ code: "ER_LOCK_DEADLOCK", errno: 1213 })).toBe(true);
    expect(isLockContentionError({ code: "ER_DUP_ENTRY", errno: 1062 })).toBe(false);
    expect(isLockContentionError(new Error("boom"))).toBe(false);
    expect(isLockContentionError(null)).toBe(false);
  });

  it("withShortLockWait restores the default even when the work throws", async () => {
    const query = vi.fn(async (_sql: string) => [{}, []] as unknown[]);
    const conn = { query } as unknown as PoolConnection;
    await expect(
      withShortLockWait(conn, 6, async () => {
        throw Object.assign(new Error("Lock wait timeout exceeded"), { errno: 1205 });
      }),
    ).rejects.toThrow("Lock wait timeout");
    expect(query.mock.calls.map((c) => c[0])).toEqual([
      "SET SESSION innodb_lock_wait_timeout = 6",
      "SET SESSION innodb_lock_wait_timeout = DEFAULT",
    ]);
  });
});
