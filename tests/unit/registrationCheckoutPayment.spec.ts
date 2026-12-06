import { describe, expect, it } from "vitest";
import {
  registrationCheckoutEnsureKey,
  registrationCheckoutIsReady,
} from "../../client/utils/registrationCheckoutPayment";
import type { RegistrationCheckoutResponse } from "@shared/api";

const stripeCheckout = (extra: Partial<RegistrationCheckoutResponse> = {}) =>
  ({
    paymentPublicUuid: "p-1",
    clientSecret: "pi_1_secret_x",
    amountCents: 19980,
    provider: "stripe",
    ...extra,
  }) as RegistrationCheckoutResponse;

describe("registrationCheckoutIsReady", () => {
  it("treats an empty applied code as no code (group state stores \"\")", () => {
    expect(registrationCheckoutIsReady(stripeCheckout(), 19980, "")).toBe(true);
    expect(registrationCheckoutIsReady(stripeCheckout(), 19980, undefined)).toBe(true);
    expect(registrationCheckoutIsReady(stripeCheckout({ discountCode: null as never }), 19980, "  ")).toBe(true);
  });

  it("matches codes case-insensitively and rejects a different code", () => {
    expect(registrationCheckoutIsReady(stripeCheckout({ discountCode: "QA10" }), 19980, "qa10")).toBe(true);
    expect(registrationCheckoutIsReady(stripeCheckout({ discountCode: "QA10" }), 19980, "")).toBe(false);
    expect(registrationCheckoutIsReady(stripeCheckout(), 19980, "QA10")).toBe(false);
  });

  it("is not ready when the amount changed", () => {
    expect(registrationCheckoutIsReady(stripeCheckout(), 30000, "")).toBe(false);
  });

  it("builds the same ensure key for empty and missing codes", () => {
    expect(registrationCheckoutEnsureKey(100, "")).toBe(registrationCheckoutEnsureKey(100, undefined));
  });
});
