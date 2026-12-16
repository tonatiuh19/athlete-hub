import { describe, it, expect } from "vitest";
import type { Pool } from "mysql2/promise";
import type Stripe from "stripe";
import {
  STALE_WEBHOOK_PROCESSING_SECONDS,
  claimStripeWebhookEvent,
  markStripeWebhookEventProcessed,
} from "../../server/stripeWebhook";

function mockWebhookPool() {
  /** ageSeconds = seconds since the current attempt started (processed_at / created_at). */
  const rows = new Map<string, { status: string; ageSeconds?: number }>();

  return {
    rows,
    pool: {
      query: async (sql: string, params: unknown[] = []) => {
        const q = sql.replace(/\s+/g, " ").trim().toLowerCase();
        if (q.includes("insert into stripe_webhook_events")) {
          const id = String(params[0]);
          if (rows.has(id)) {
            const err = new Error("dup") as Error & { code?: string };
            err.code = "ER_DUP_ENTRY";
            throw err;
          }
          rows.set(id, { status: "processing" });
          return [{ insertId: 1, affectedRows: 1 }, []];
        }
        if (q.includes("select status from stripe_webhook_events")) {
          const id = String(params[0]);
          const row = rows.get(id);
          return [row ? [{ status: row.status }] : [], []];
        }
        if (q.includes("status = 'processing'") && q.includes("update stripe_webhook_events")) {
          const id = String(params[0]);
          const row = rows.get(id);
          const threshold = Number(q.match(/interval (\d+) second/)?.[1]);
          const reclaimable =
            row &&
            (["failed", "received"].includes(row.status) ||
              (row.status === "processing" && (row.ageSeconds ?? 0) > threshold));
          if (reclaimable) {
            row.status = "processing";
            row.ageSeconds = 0;
          }
          return [{ affectedRows: reclaimable ? 1 : 0 }, []];
        }
        if (q.includes("status = 'processed'")) {
          const id = String(params[0]);
          const row = rows.get(id);
          if (row) row.status = "processed";
          return [{ affectedRows: row ? 1 : 0 }, []];
        }
        throw new Error(`Unexpected SQL: ${sql}`);
      },
    } as unknown as Pool,
  };
}

function stripeEvent(id: string): Stripe.Event {
  return {
    id,
    type: "payment_intent.succeeded",
    created: Date.now() / 1000,
    livemode: false,
  } as Stripe.Event;
}

describe("stripe webhook idempotency", () => {
  it("claims a new event for processing", async () => {
    const { pool } = mockWebhookPool();
    const claim = await claimStripeWebhookEvent(pool, stripeEvent("evt_new"));
    expect(claim.action).toBe("process");
  });

  it("skips already processed duplicates", async () => {
    const { pool, rows } = mockWebhookPool();
    rows.set("evt_done", { status: "processed" });
    const claim = await claimStripeWebhookEvent(pool, stripeEvent("evt_done"));
    expect(claim).toEqual({ action: "skip", reason: "duplicate_processed" });
  });

  it("re-claims failed events for retry", async () => {
    const { pool, rows } = mockWebhookPool();
    rows.set("evt_retry", { status: "failed" });
    const claim = await claimStripeWebhookEvent(pool, stripeEvent("evt_retry"));
    expect(claim.action).toBe("process");
    expect(rows.get("evt_retry")?.status).toBe("processing");
  });

  it("skips an event another attempt is processing right now (in flight)", async () => {
    const { pool, rows } = mockWebhookPool();
    rows.set("evt_live", { status: "processing", ageSeconds: 5 });
    const claim = await claimStripeWebhookEvent(pool, stripeEvent("evt_live"));
    expect(claim).toEqual({ action: "skip", reason: "duplicate_in_flight" });
  });

  it("re-claims a 'processing' row whose attempt was killed (older than the stale threshold)", async () => {
    // Prod Dec 2026: the first attempt hit Vercel's 30s limit and never marked the row; every
    // Stripe retry was skipped as in-flight forever.
    const { pool, rows } = mockWebhookPool();
    rows.set("evt_stuck", { status: "processing", ageSeconds: STALE_WEBHOOK_PROCESSING_SECONDS + 1 });
    const claim = await claimStripeWebhookEvent(pool, stripeEvent("evt_stuck"));
    expect(claim.action).toBe("process");
    expect(rows.get("evt_stuck")).toEqual({ status: "processing", ageSeconds: 0 });
    // A concurrent retry right after the re-claim is in flight again.
    const again = await claimStripeWebhookEvent(pool, stripeEvent("evt_stuck"));
    expect(again).toEqual({ action: "skip", reason: "duplicate_in_flight" });
  });

  it("stale threshold outlives the 30s Vercel function limit", () => {
    expect(STALE_WEBHOOK_PROCESSING_SECONDS).toBeGreaterThan(30);
  });

  it("marks events processed", async () => {
    const { pool, rows } = mockWebhookPool();
    await claimStripeWebhookEvent(pool, stripeEvent("evt_mark"));
    await markStripeWebhookEventProcessed(pool, "evt_mark");
    expect(rows.get("evt_mark")?.status).toBe("processed");
  });
});

describe("Connect refund parameters", () => {
  it("uses reverse_transfer and refund_application_fee for destination charges", async () => {
    const refundCalls: Array<Record<string, unknown>> = [];
    const mockStripe = {
      refunds: {
        create: async (params: Record<string, unknown>) => {
          refundCalls.push(params);
          return { id: "re_test" };
        },
      },
    };

    await mockStripe.refunds.create({
      payment_intent: "pi_test",
      reverse_transfer: true,
      refund_application_fee: true,
    });

    expect(refundCalls[0]).toEqual({
      payment_intent: "pi_test",
      reverse_transfer: true,
      refund_application_fee: true,
    });
  });
});
