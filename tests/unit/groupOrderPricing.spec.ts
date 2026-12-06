import { describe, it, expect } from "vitest";
import { computeGroupOrderPreview } from "../../shared/groupOrderPricing.js";

const line = (lineId: string, priceCents: number, extras: Array<[string, number, number]> = []) => ({
  lineId,
  categoryPriceCents: priceCents,
  extras: extras.map(([name, quantity, unitPriceCents]) => ({ name, quantity, unitPriceCents })),
});

describe("computeGroupOrderPreview", () => {
  it("applies the service fee once on the order subtotal", () => {
    const p = computeGroupOrderPreview({
      lines: [line("a", 25000), line("b", 25000, [["Playera", 1, 0]])],
      serviceFeePercent: 9,
      feePresentation: "pass_through",
    });
    expect(p.subtotalCents).toBe(50000);
    expect(p.serviceFeeCents).toBe(4500);
    expect(p.totalCents).toBe(54500);
    expect(p.lines[1].extras).toEqual([{ name: "Playera", quantity: 1, totalCents: 0 }]);
  });

  it("adds extras (unit × quantity) to the line before the fee", () => {
    const p = computeGroupOrderPreview({
      lines: [line("a", 25000, [["Kit", 2, 5000]])],
      serviceFeePercent: 9,
      feePresentation: "pass_through",
    });
    expect(p.lines[0].listPriceCents).toBe(35000);
    expect(p.serviceFeeCents).toBe(3150);
    expect(p.totalCents).toBe(38150);
  });

  it("keeps the sticker price when the organizer absorbs fees", () => {
    const p = computeGroupOrderPreview({
      lines: [line("a", 25000), line("b", 25000)],
      serviceFeePercent: 9,
      feePresentation: "absorb_all",
    });
    expect(p.totalCents).toBe(50000);
  });

  it("previews a percent discount on the registration subtotal", () => {
    const p = computeGroupOrderPreview({
      lines: [line("a", 25000), line("b", 25000)],
      serviceFeePercent: 9,
      feePresentation: "pass_through",
      discount: { discountType: "percent", discountValue: 10, appliesTo: "registration" },
    });
    expect(p.discountAmountCents).toBe(5000);
    expect(p.totalCents).toBe(45000 + 4050);
    expect(p.discountError).toBeNull();
  });
});
