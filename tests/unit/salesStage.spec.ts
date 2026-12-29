import { describe, expect, it } from "vitest";
import { currentStageOf } from "@shared/priceTiers";
import { declineReason } from "@shared/eventInsights";
import { checkoutCategoryIds, closedStageFor, isUnpaidIntent } from "../../server/salesStage";
import type { Pool } from "mysql2/promise";

const cat = (id: number, name: string, opens: string, closes: string, group: string | null = "12K") => ({
  id, name, price_group: group, sort_order: id, capacity: null, sold_count: 0, is_active: 1,
  registration_opens_at: opens, registration_closes_at: closes,
});
const cats = [
  cat(1, "12K · Preventa", "2026-12-16T05:00:00Z", "2026-12-22T05:00:00Z"),
  cat(2, "12K · Regular", "2026-12-22T06:00:00Z", "2027-03-01T04:59:59Z"),
  cat(3, "12K · Extemporánea", "2027-03-01T05:00:00Z", "2027-03-06T04:59:59Z"),
  cat(4, "Kids", "2026-12-16T05:00:00Z", "2026-12-22T05:00:00Z", null),
];
const at = (iso: string) => Date.parse(iso);

describe("currentStageOf", () => {
  it("finds the stage on sale after one closes", () => {
    expect(currentStageOf(1, cats, at("2026-12-28T00:00:00Z"))?.id).toBe(2);
    expect(currentStageOf(1, cats, at("2027-03-02T00:00:00Z"))?.id).toBe(3);
  });
  it("is null while still on sale, in a gap, after the last stage and for ungrouped categories", () => {
    expect(currentStageOf(1, cats, at("2026-12-20T00:00:00Z"))).toBeNull();
    expect(currentStageOf(1, cats, at("2026-12-22T05:30:00Z"))).toBeNull();
    expect(currentStageOf(1, cats, at("2027-03-07T00:00:00Z"))).toBeNull();
    expect(currentStageOf(4, cats, at("2026-12-28T00:00:00Z"))).toBeNull();
  });
});

describe("closedStageFor", () => {
  const db = (closes = "2027-03-06T04:59:00Z") =>
    ({
      query: async (sql: string) => [
        /FROM events/.test(sql)
          ? [{ start_date: "2027-03-14T11:00:00Z", end_date: null, registration_opens_at: "2026-12-16T05:00:00Z", registration_closes_at: closes }]
          : cats,
      ],
    }) as unknown as Pool;
  it("names a replacement per closed line and ignores open ones", async () => {
    const meta = { lineItems: [{ categoryId: 1 }, { categoryId: 2 }, { categoryId: 4 }] };
    expect(await closedStageFor(db(), 9, meta, at("2026-12-28T00:00:00Z"))).toEqual({
      eventClosed: false, replacements: { 1: 2, 4: null },
    });
  });
  it("is null while everything sells; no replacement once the event closed", async () => {
    expect(await closedStageFor(db(), 9, { categoryId: 1 }, at("2026-12-20T00:00:00Z"))).toBeNull();
    expect(await closedStageFor(db("2026-12-27T00:00:00Z"), 9, { categoryId: 1 }, at("2026-12-28T00:00:00Z"))).toEqual({
      eventClosed: true, replacements: { 1: null },
    });
  });
});

describe("unpaid checkouts of a closed stage", () => {
  it("only intents nobody paid are cancelable — never a voucher, transfer or charge", () => {
    const pi = (status: string, type?: string) => isUnpaidIntent({ status, next_action: type ? { type } : null } as never);
    expect(pi("requires_payment_method")).toBe(true);
    expect(pi("requires_action", "use_stripe_sdk")).toBe(true);
    for (const t of ["oxxo_display_details", "display_bank_transfer_instructions"]) expect(pi("requires_action", t)).toBe(false);
    for (const s of ["processing", "succeeded", "requires_capture"]) expect(pi(s)).toBe(false);
  });
  it("reads single and group metadata; is not counted as a card decline", () => {
    expect(checkoutCategoryIds({ categoryId: "5" })).toEqual([5]);
    expect(checkoutCategoryIds({ categoryId: 5, lineItems: [{ categoryId: 1 }, { categoryId: 1 }] })).toEqual([1]);
    expect(declineReason("stage_closed")).toBeNull();
  });
});
