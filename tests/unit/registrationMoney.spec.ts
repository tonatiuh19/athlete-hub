import { describe, expect, it } from "vitest";
import {
  allocatePaymentMoney,
  noPaymentMoney,
  paymentMoney,
  registrationMoneyCsvCells,
  splitCents,
  sumRegistrationMoney,
} from "@shared/registrationMoney";

const card = {
  status: "succeeded",
  amount_cents: 61301,
  registration_amount_cents: 55000,
  triboo_fee_cents: 3393,
  processor_fee_cents: 2908,
  refunded_cents: 0,
};

describe("paymentMoney", () => {
  it("pass-through card: net equals the registration price", () => {
    const m = paymentMoney(card);
    expect(m).toMatchObject({ state: "paid", paid_cents: 61301, net_cents: 55000 });
  });

  it("full refund keeps only the processing fee loss", () => {
    const m = paymentMoney({ ...card, status: "refunded" });
    expect(m).toMatchObject({ state: "refunded", refunded_cents: 61301, triboo_fee_cents: 0, net_cents: -2908 });
  });

  it("partial refund subtracts the refunded amount", () => {
    const m = paymentMoney({ ...card, status: "partially_refunded", refunded_cents: 10000 });
    expect(m).toMatchObject({ state: "partially_refunded", net_cents: 45000 });
  });

  it("legacy payment without fee columns nets the registration amount", () => {
    const m = paymentMoney({ ...card, triboo_fee_cents: null, processor_fee_cents: null });
    expect(m.net_cents).toBe(55000);
  });

  it("absorb-all event: fees come out of the sticker price", () => {
    const m = paymentMoney({ ...card, amount_cents: 55000, registration_amount_cents: 55000 });
    expect(m.net_cents).toBe(55000 - 3393 - 2908);
  });

  it("failed or pending payments moved no money", () => {
    expect(paymentMoney({ ...card, status: "failed" }).state).toBe("unpaid");
    expect(noPaymentMoney(0).state).toBe("free");
  });
});

describe("group split", () => {
  it("splits to the exact cent", () => {
    expect(splitCents(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(splitCents(-100, [1, 1, 1])).toEqual([-34, -33, -33]);
    expect(splitCents(10, [0, 0])).toEqual([5, 5]);
  });

  it("runners add up to the real charge (no per-runner rounding overstatement)", () => {
    const pay = paymentMoney({
      status: "succeeded",
      amount_cents: 133099,
      registration_amount_cents: 120000,
      triboo_fee_cents: 7000,
      processor_fee_cents: 6099,
      refunded_cents: 0,
    });
    const parts = allocatePaymentMoney(pay, [66731, 66731]);
    const sum = sumRegistrationMoney(parts);
    expect(sum.paid_cents).toBe(133099);
    expect(sum.net_cents).toBe(pay.net_cents);
    for (const p of parts) expect(p.net_cents).toBe(p.paid_cents - p.triboo_fee_cents - p.processor_fee_cents);
  });
});

describe("registrationMoneyCsvCells", () => {
  it("formats paid, refunded, fees and net", () => {
    expect(registrationMoneyCsvCells(paymentMoney(card), 0)).toEqual(["613.01", "0.00", "33.93", "29.08", "550.00"]);
  });
});
