import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import type Stripe from "stripe";
import { describe, expect, it, vi } from "vitest";
import { finalizeGroupRegistrationOrder } from "../../server/groupRegistration.js";

/**
 * Regression: the client confirm races the payment_intent.succeeded webhook. The webhook commits
 * the group order first; the confirm's transaction then finds the order "confirmed" (locking read)
 * but on TiDB a plain SELECT still sees the transaction's start snapshot, i.e. no registrations.
 * finalizeGroupRegistrationOrder returned registrations: [] and /register/confirm answered 402
 * although the athlete was charged and registered. Found by tests/e2e/paid-checkout.api.e2e.ts.
 */
function snapshotIsolatedConn(committedRegs: RowDataPacket[]) {
  const query = vi.fn(async (sql: string) => {
    if (/FROM registration_orders/.test(sql)) {
      return [[{ id: 77, status: "confirmed" }]];
    }
    if (/FROM registrations r/.test(sql)) {
      // Current read sees the other transaction's commit; the stale snapshot does not.
      return [/FOR UPDATE/.test(sql) ? committedRegs : []];
    }
    throw new Error(`unexpected query: ${sql}`);
  });
  return { conn: { query } as unknown as PoolConnection, query };
}

describe("finalizeGroupRegistrationOrder replay", () => {
  it("returns the registrations a concurrent finalize already committed", async () => {
    const regs = [
      { id: 11, public_uuid: "r1", purchaser_athlete_id: 1, athlete_id: 1, guest_claim_token: null },
      { id: 12, public_uuid: "r2", purchaser_athlete_id: 1, athlete_id: 2, guest_claim_token: "claim" },
    ] as unknown as RowDataPacket[];
    const { conn } = snapshotIsolatedConn(regs);
    const result = await finalizeGroupRegistrationOrder(
      conn,
      { event_id: 5, athlete_id: 1 } as unknown as RowDataPacket,
      { orderPublicUuid: "order-1" } as never,
      {} as Stripe.PaymentIntent,
    );
    expect(result.success).toBe(true);
    expect(result.orderPublicUuid).toBe("order-1");
    expect(result.registrations?.map((r) => r.public_uuid)).toEqual(["r1", "r2"]);
    expect(result.registrations?.[1]).toMatchObject({ wallet_held_by_purchaser: true });
    // The caller (after commit) re-delivers confirmation emails, deduped by notification_queue:
    // the request that created the order may have been killed before sending them.
    expect(result.registrationIds).toEqual([11, 12]);
    expect(result.orderId).toBe(77);
  });
});
