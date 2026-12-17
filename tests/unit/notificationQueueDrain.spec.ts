import { describe, expect, it, vi } from "vitest";
import type { Pool } from "mysql2/promise";
import {
  drainQueuedEmails,
  enqueueEmailBatch,
  queueBatchIdempotencyKey,
  type BatchSender,
} from "../../server/notificationDispatch";

/**
 * In-memory notification_queue that understands exactly the statements the queue issues.
 * `now` is a manual clock (minutes) so lease / retry timing is deterministic.
 */
type Row = {
  id: number;
  status: "pending" | "sent" | "failed";
  to_address: string;
  subject: string;
  body: string;
  payload: Record<string, unknown>;
  scheduled_for: number;
  created_at: number;
  error_message?: string | null;
};

function fakeQueue() {
  const rows: Row[] = [];
  let nextId = 1;
  const clock = { now: 0 };
  const due = (r: Row) => r.status === "pending" && r.scheduled_for <= clock.now;
  const pool = {
    query: vi.fn(async (sql: string, params: unknown[] = []) => {
      const q = sql.replace(/\s+/g, " ").trim();
      // enqueue: existing keys
      if (q.startsWith("SELECT JSON_UNQUOTE(JSON_EXTRACT(payload_json, '$.registration_id')) AS sub")) {
        const [type, key, windowMin] = params as [string, string, number | undefined];
        const keyField = /'\$\.(\w+)'\)\) = \?/.exec(q.split("AND")[2] ?? "")?.[1] ?? "change_key";
        return [
          rows
            .filter(
              (r) =>
                r.payload.type === type &&
                String(r.payload[keyField]) === key &&
                (windowMin == null || r.created_at >= clock.now - windowMin),
            )
            .map((r) => ({ sub: String(r.payload.registration_id) })),
          [],
        ];
      }
      if (q.startsWith("INSERT INTO notification_queue")) {
        for (let i = 0; i < params.length; i += 6) {
          const [, , to, subject, html, payload] = params.slice(i, i + 6) as string[];
          rows.push({
            id: nextId++,
            status: "pending",
            to_address: to,
            subject,
            body: html,
            payload: JSON.parse(payload),
            scheduled_for: clock.now,
            created_at: clock.now,
          });
        }
        return [{ affectedRows: params.length / 6 }, []];
      }
      // drain: due rows (optionally restricted to one batch_key)
      if (q.startsWith("SELECT id, JSON_UNQUOTE(JSON_EXTRACT(payload_json, '$.batch_key')) AS batch_key")) {
        const sameBatch = q.includes("'$.batch_key')) = ?");
        const types = sameBatch ? null : (params as string[]);
        const limit = Number(/LIMIT (\d+)/.exec(q)?.[1] ?? 100);
        return [
          rows
            .filter((r) => due(r))
            .filter((r) =>
              sameBatch ? r.payload.batch_key === params[0] : types!.includes(String(r.payload.type)),
            )
            .sort((a, b) => a.id - b.id)
            .slice(0, limit)
            .map((r) => ({ id: r.id, batch_key: (r.payload.batch_key as string) ?? null })),
          [],
        ];
      }
      if (q.startsWith("UPDATE notification_queue SET scheduled_for = NOW() + INTERVAL")) {
        const r = rows.find((x) => x.id === Number(params[0]));
        if (!r || !due(r)) return [{ affectedRows: 0 }, []];
        r.scheduled_for = clock.now + 10;
        return [{ affectedRows: 1 }, []];
      }
      if (q.startsWith("SELECT id, to_address, subject, body, payload_json FROM notification_queue")) {
        return [
          rows
            .filter((r) => (params as number[]).includes(r.id))
            .map((r) => ({ ...r, payload_json: JSON.stringify(r.payload) })),
          [],
        ];
      }
      if (q.startsWith("UPDATE notification_queue SET payload_json = JSON_SET(COALESCE(payload_json, JSON_OBJECT()), '$.batch_key', ?)")) {
        const [key, ...ids] = params as [string, ...number[]];
        for (const r of rows) if (ids.includes(r.id)) r.payload.batch_key = key;
        return [{ affectedRows: ids.length }, []];
      }
      if (q.startsWith("UPDATE notification_queue SET status = 'sent'")) {
        const r = rows.find((x) => x.id === Number(params[0]))!;
        r.status = "sent";
        return [{ affectedRows: 1 }, []];
      }
      if (q.startsWith("UPDATE notification_queue SET status = ?, error_message = ?")) {
        const [status, err, attempts, id] = params as [Row["status"], string, number, number];
        const r = rows.find((x) => x.id === Number(id))!;
        r.status = status;
        r.error_message = err;
        r.scheduled_for = clock.now + 5;
        r.payload.attempts = attempts;
        return [{ affectedRows: 1 }, []];
      }
      throw new Error(`Unmocked SQL: ${q.slice(0, 120)}`);
    }),
  };
  return { pool: pool as unknown as Pool, rows, clock };
}

const TYPE = "event_changed";
const mail = (regId: number, to = `a${regId}@test.local`) => ({
  recipientType: "athlete" as const,
  recipientId: regId,
  toAddress: to,
  subject: "Cambio",
  html: "<p>x</p>",
  text: "x",
  payload: { type: TYPE, registration_id: regId },
});

async function enqueue(pool: Pool, key: string, regIds: number[], windowMin?: number) {
  return enqueueEmailBatch(pool, {
    type: TYPE,
    keyField: "change_key",
    keyValue: key,
    subKeyField: "registration_id",
    emails: regIds.map((id) => mail(id)),
    dedupeWindowMinutes: windowMin,
  });
}

const okSender = (): BatchSender & ReturnType<typeof vi.fn> =>
  vi.fn(async (emails: unknown[]) => emails.map(() => ({ ok: true }))) as never;

describe("queueBatchIdempotencyKey", () => {
  it("is order-independent and unique per row set", () => {
    expect(queueBatchIdempotencyKey([3, 1, 2])).toBe(queueBatchIdempotencyKey([1, 2, 3]));
    expect(queueBatchIdempotencyKey([1, 2, 3])).not.toBe(queueBatchIdempotencyKey([1, 2]));
    expect(queueBatchIdempotencyKey([1, 2, 3])).toMatch(/^nq-[0-9a-f]{32}$/);
  });
});

describe("drainQueuedEmails — provider idempotency", () => {
  it("sends each batch once with a key derived from its rows, persisted before sending", async () => {
    const { pool, rows } = fakeQueue();
    await enqueue(pool, "k1", [11, 12, 13]);
    const send = vi.fn(async (emails: unknown[], opts?: { idempotencyKey?: string }) => {
      // Key is already on every row when the provider is called (crash-safe).
      expect(rows.every((r) => r.payload.batch_key === opts?.idempotencyKey)).toBe(true);
      return emails.map(() => ({ ok: true }));
    });
    const res = await drainQueuedEmails(pool, send as never, { types: [TYPE], budgetMs: 5_000 });
    expect(res).toMatchObject({ sent: 3, failed: 0 });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][1]).toEqual({ idempotencyKey: queueBatchIdempotencyKey([1, 2, 3]) });
    expect(rows.every((r) => r.status === "sent")).toBe(true);
  });

  it("timeout after the provider accepted: the retry resends the SAME rows with the SAME key", async () => {
    const { pool, rows, clock } = fakeQueue();
    await enqueue(pool, "k1", [11, 12]);
    const keys: string[] = [];
    const sets: string[][] = [];
    let call = 0;
    const send = vi.fn(async (emails: Array<{ to: string }>, opts?: { idempotencyKey?: string }) => {
      keys.push(opts!.idempotencyKey!);
      sets.push(emails.map((e) => e.to));
      if (call++ === 0) throw new Error("ETIMEDOUT"); // outcome unknown
      return emails.map(() => ({ ok: true }));
    });
    await drainQueuedEmails(pool, send as never, { types: [TYPE], budgetMs: 5_000 });
    expect(rows.every((r) => r.status === "pending" && r.payload.attempts === 1)).toBe(true);

    // New notices arrive before the retry: they must NOT be mixed into the retried batch.
    await enqueue(pool, "k2", [21, 22]);
    clock.now += 6;
    await drainQueuedEmails(pool, send as never, { types: [TYPE], budgetMs: 5_000 });

    expect(keys[1]).toBe(keys[0]);
    expect(sets[1]).toEqual(sets[0]);
    // The new rows go out in their own batch with their own key.
    expect(sets[2]).toEqual(["a21@test.local", "a22@test.local"]);
    expect(keys[2]).not.toBe(keys[0]);
    expect(rows.every((r) => r.status === "sent")).toBe(true);
  });

  it("crash after the provider accepted (rows never marked sent): lease expiry retries with the same key", async () => {
    const { pool, rows, clock } = fakeQueue();
    await enqueue(pool, "k1", [11, 12]);
    const keys: string[] = [];
    const crashing = vi.fn(async (_e: unknown[], opts?: { idempotencyKey?: string }) => {
      keys.push(opts!.idempotencyKey!);
      throw new Error("process killed mid-flight");
    });
    await drainQueuedEmails(pool, crashing as never, { types: [TYPE], budgetMs: 5_000 });
    clock.now += 11; // past the 10-min lease and the 5-min retry delay
    const send = okSender();
    await drainQueuedEmails(pool, send, { types: [TYPE], budgetMs: 5_000 });
    expect(send.mock.calls[0][1]).toEqual({ idempotencyKey: keys[0] });
    expect(rows.every((r) => r.status === "sent")).toBe(true);
  });

  it("gives up after 3 attempts and marks rows failed (no infinite retries)", async () => {
    const { pool, rows, clock } = fakeQueue();
    await enqueue(pool, "k1", [11]);
    const failing = vi.fn(async (e: unknown[]) => e.map(() => ({ ok: false, error: "422 invalid" })));
    for (let i = 0; i < 4; i++) {
      await drainQueuedEmails(pool, failing as never, { types: [TYPE], budgetMs: 5_000 });
      clock.now += 6;
    }
    expect(failing).toHaveBeenCalledTimes(3);
    expect(rows[0]).toMatchObject({ status: "failed", error_message: "422 invalid" });
  });

  it("a second concurrent drain cannot claim rows leased by the first", async () => {
    const { pool } = fakeQueue();
    await enqueue(pool, "k1", [11, 12]);
    let inner: Promise<unknown> | null = null;
    const send = vi.fn(async (emails: unknown[]) => {
      if (!inner) inner = drainQueuedEmails(pool, send as never, { types: [TYPE], budgetMs: 5_000 });
      return emails.map(() => ({ ok: true }));
    });
    await drainQueuedEmails(pool, send as never, { types: [TYPE], budgetMs: 5_000 });
    await inner;
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("only drains the requested notification types", async () => {
    const { pool, rows } = fakeQueue();
    await enqueue(pool, "k1", [11]);
    rows[0].payload.type = "something_else";
    const send = okSender();
    const res = await drainQueuedEmails(pool, send, { types: [TYPE], budgetMs: 5_000 });
    expect(send).not.toHaveBeenCalled();
    expect(res.remaining).toBe(false);
  });
});

describe("enqueueEmailBatch — change dedupe", () => {
  it("a retried save inside the window queues nothing new; only missing recipients are added", async () => {
    const { pool, rows } = fakeQueue();
    expect(await enqueue(pool, "change-A", [11, 12], 30)).toBe(2);
    expect(await enqueue(pool, "change-A", [11, 12], 30)).toBe(0);
    expect(await enqueue(pool, "change-A", [11, 12, 13], 30)).toBe(1);
    expect(rows).toHaveLength(3);
  });

  it("the same change made again after the window is a new notice", async () => {
    const { pool, clock } = fakeQueue();
    await enqueue(pool, "change-A", [11], 30);
    clock.now += 31;
    expect(await enqueue(pool, "change-A", [11], 30)).toBe(1);
  });

  it("a different change to the same event notifies again", async () => {
    const { pool } = fakeQueue();
    await enqueue(pool, "change-A", [11], 30);
    expect(await enqueue(pool, "change-B", [11], 30)).toBe(1);
  });
});
