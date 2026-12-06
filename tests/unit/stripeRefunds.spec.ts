import { describe, expect, it } from "vitest";
import {
  buildStripeRefundParams,
  isConnectDestinationPayment,
} from "../../server/stripeRefunds.js";

describe("stripeRefunds", () => {
  it("detects destination charges via transfer id", () => {
    expect(
      isConnectDestinationPayment({
        stripe_payment_intent_id: "pi_test",
        stripe_transfer_id: "tr_test",
      }),
    ).toBe(true);
  });

  it("detects destination charges via metadata", () => {
    expect(
      isConnectDestinationPayment({
        stripe_payment_intent_id: "pi_test",
        metadata_json: { connect_charge_mode: "destination" },
      }),
    ).toBe(true);
  });

  it("treats platform charges as non-destination", () => {
    expect(
      isConnectDestinationPayment({
        stripe_payment_intent_id: "pi_test",
        metadata_json: { connect_charge_mode: "platform_legacy" },
      }),
    ).toBe(false);
  });

  it("adds transfer reversal only for destination charges", () => {
    expect(
      buildStripeRefundParams("pi_dest", {
        stripe_payment_intent_id: "pi_dest",
        metadata_json: { connect_charge_mode: "destination" },
      }),
    ).toEqual({
      payment_intent: "pi_dest",
      reverse_transfer: true,
      refund_application_fee: true,
    });

    expect(
      buildStripeRefundParams("pi_plat", {
        stripe_payment_intent_id: "pi_plat",
        metadata_json: { connect_charge_mode: "platform_legacy" },
      }),
    ).toEqual({ payment_intent: "pi_plat" });
  });
});

import { requiresManualRefund, v2TribooFeeRefundCents } from "../../server/stripeRefunds";

describe("v2 fee-plan refunds", () => {
  it("destination v2 refunds don't return the whole application fee", () => {
    expect(
      buildStripeRefundParams("pi_v2", {
        stripe_payment_intent_id: "pi_v2",
        metadata_json: { connect_charge_mode: "destination" },
        fee_plan_id: 1,
      }),
    ).toEqual({ payment_intent: "pi_v2", reverse_transfer: true, refund_application_fee: false });
  });
  it("returns only Triboo fee + IVA to the organizer", () => {
    expect(v2TribooFeeRefundCents({ fee_plan_id: 1, triboo_fee_cents: 2750, triboo_fee_iva_cents: 440 })).toBe(3190);
    expect(v2TribooFeeRefundCents({ fee_plan_id: null, triboo_fee_cents: 2750 })).toBe(0);
  });
  it("OXXO and SPEI require manual refunds", () => {
    expect(requiresManualRefund("oxxo")).toBe(true);
    expect(requiresManualRefund("spei")).toBe(true);
    expect(requiresManualRefund("card")).toBe(false);
    expect(requiresManualRefund(null)).toBe(false);
  });
});
