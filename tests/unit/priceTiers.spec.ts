import { describe, expect, it } from "vitest";
import {
  athleteVisibleCategories,
  collapsePriceTiers,
  isTierPriceHidden,
  priceTierSaveError,
  normalizePriceGroup,
  priceTierIssues,
  priceTierLabel,
  suggestPriceGroup,
  isTierOpenedEarly,
  priceTierItemStatus,
} from "@shared/priceTiers";

// Raíces del Sol 2027 windows (UTC; Cancun = UTC−5).
const W = {
  pre: ["2026-12-16T05:00:00.000Z", "2026-12-21T04:59:59.000Z"],
  reg: ["2026-12-21T05:00:00.000Z", "2027-03-01T04:59:59.000Z"],
  late: ["2027-03-01T05:00:00.000Z", "2027-03-06T04:59:59.000Z"],
} as const;
let nextId = 1;
const cat = (name: string, group: string | null, w: readonly [string, string] | null, sort = 0) => ({
  id: nextId++,
  name,
  price_group: group,
  registration_opens_at: w?.[0] ?? null,
  registration_closes_at: w?.[1] ?? null,
  sort_order: sort,
});

const raices = () => {
  nextId = 1;
  return [
    cat("6K · Preventa", "6K", W.pre, 0),
    cat("6K · Regular", "6K", W.reg, 1),
    cat("6K · Extemporánea", "6K", W.late, 2),
    cat("12K · Preventa", "12K", W.pre, 3),
    cat("12K · Regular", "12K", W.reg, 4),
    cat("12K · Extemporánea", "12K", W.late, 5),
  ];
};
const at = (iso: string) => Date.parse(iso);

describe("collapsePriceTiers", () => {
  it("before sales start: one card per group showing the first tier with an 'opens' countdown", () => {
    const items = collapsePriceTiers(raices(), at("2026-12-15T12:00:00Z"));
    expect(items.map((i) => i.category.name)).toEqual(["6K · Preventa", "12K · Preventa"]);
    expect(items[0].nextChange).toEqual({ at: W.pre[0], kind: "opens" });
    expect(items[0].tiers!.map((t) => t.status)).toEqual(["not_open", "not_open", "not_open"]);
  });

  it("during a tier: shows it with a 'price_up' countdown; earlier tiers closed, later locked", () => {
    const [six] = collapsePriceTiers(raices(), at("2027-01-10T12:00:00Z"));
    expect(six.category.name).toBe("6K · Regular");
    expect(six.currentIndex).toBe(1);
    expect(six.nextChange).toEqual({ at: W.reg[1], kind: "price_up" });
    expect(six.tiers!.map((t) => [t.label, t.status, t.isCurrent])).toEqual([
      ["Preventa", "closed", false],
      ["Regular", "open", true],
      ["Extemporánea", "not_open", false],
    ]);
  });

  it("last tier counts down to sales closing", () => {
    const [six] = collapsePriceTiers(raices(), at("2027-03-03T12:00:00Z"));
    expect(six.category.name).toBe("6K · Extemporánea");
    expect(six.nextChange?.kind).toBe("closes");
  });

  it("exact seam: 04:59:59 belongs to Preventa, 05:00:00 to Regular", () => {
    expect(collapsePriceTiers(raices(), at("2026-12-21T04:59:59Z"))[0].category.name).toBe("6K · Preventa");
    expect(collapsePriceTiers(raices(), at("2026-12-21T05:00:00Z"))[0].category.name).toBe("6K · Regular");
  });

  it("in a gap between tiers shows the next tier (locked, 'opens')", () => {
    const cats = raices();
    cats[1].registration_opens_at = "2026-12-23T05:00:00.000Z";
    const [six] = collapsePriceTiers(cats, at("2026-12-22T12:00:00Z"));
    expect(six.category.name).toBe("6K · Regular");
    expect(six.nextChange?.kind).toBe("opens");
  });

  it("after every tier ended shows the last tier, all closed, no countdown", () => {
    const [six] = collapsePriceTiers(raices(), at("2027-04-01T00:00:00Z"));
    expect(six.category.name).toBe("6K · Extemporánea");
    expect(six.tiers!.every((t) => t.status === "closed")).toBe(true);
    expect(six.nextChange).toBeNull();
  });

  it("orders tiers by opening time even if staff sort order disagrees", () => {
    const cats = raices().slice(0, 3);
    cats[0].sort_order = 9;
    const [six] = collapsePriceTiers(cats, at("2027-01-10T12:00:00Z"));
    expect(six.tiers!.map((t) => t.label)).toEqual(["Preventa", "Regular", "Extemporánea"]);
  });

  it("leaves ungrouped categories and single-member groups untouched (backward compatible)", () => {
    nextId = 100;
    const plain = [cat("21K", null, null), cat("5K", null, W.reg), cat("Solo · A", "Solo", W.pre)];
    const items = collapsePriceTiers(plain, at("2027-01-10T12:00:00Z"));
    expect(items.map((i) => i.category.name)).toEqual(["21K", "5K", "Solo · A"]);
    expect(items.every((i) => i.tiers === null)).toBe(true);
  });

  it("keeps position: a group sits where its first category was; mixes with ungrouped", () => {
    nextId = 200;
    const mixed = [cat("Medalla", null, null), ...raices().slice(0, 3), cat("Kids", null, null)];
    expect(athleteVisibleCategories(mixed, at("2027-01-10T12:00:00Z")).map((c) => c.name)).toEqual([
      "Medalla",
      "6K · Regular",
      "Kids",
    ]);
  });

  it("group names are normalized (spacing) so '6K' and ' 6K ' are one group", () => {
    const cats = raices().slice(0, 3);
    cats[1].price_group = " 6K ";
    expect(collapsePriceTiers(cats, at("2027-01-10T12:00:00Z"))).toHaveLength(1);
  });
});

describe("helpers", () => {
  it("normalizePriceGroup", () => {
    expect(normalizePriceGroup("  6K  ")).toBe("6K");
    expect(normalizePriceGroup("")).toBeNull();
    expect(normalizePriceGroup(null)).toBeNull();
    expect(normalizePriceGroup("x".repeat(80))).toHaveLength(60);
  });
  it("suggestPriceGroup / priceTierLabel", () => {
    expect(suggestPriceGroup("6K · Preventa")).toBe("6K");
    expect(suggestPriceGroup("Medio maratón")).toBeNull();
    expect(priceTierLabel({ name: "6K · Preventa", price_group: "6K" })).toBe("Preventa");
    expect(priceTierLabel({ name: "Early bird", price_group: "6K" })).toBe("Early bird");
  });
});

describe("priceTierIssues", () => {
  it("Raíces del Sol ladder is back-to-back (no issues)", () => {
    expect(priceTierIssues(raices())).toEqual([]);
  });
  it("flags gaps, overlaps and missing bounds", () => {
    const cats = raices().slice(0, 3);
    cats[1].registration_opens_at = "2026-12-23T05:00:00.000Z"; // gap after Preventa
    cats[2].registration_opens_at = "2027-02-01T05:00:00.000Z"; // overlaps Regular
    const kinds = priceTierIssues(cats).map((i) => i.kind);
    expect(kinds).toContain("gap");
    expect(kinds).toContain("overlap");
    const missing = raices().slice(0, 3);
    missing[1].registration_closes_at = null;
    expect(priceTierIssues(missing).map((i) => i.kind)).toContain("missing_window");
  });
});

describe("review fixes", () => {
  it("groups are case-insensitive ('6k' and '6K' are one ladder)", () => {
    const cats = raices().slice(0, 3);
    cats[2].price_group = "6k";
    const items = collapsePriceTiers(cats, at("2027-01-10T12:00:00Z"));
    expect(items).toHaveLength(1);
    expect(items[0].tiers).toHaveLength(3);
  });

  it("hides the next tier's price in a gap, but not the first tier before sales start", () => {
    const gap = raices().slice(0, 3);
    gap[1].registration_opens_at = "2026-12-23T05:00:00.000Z";
    expect(isTierPriceHidden(collapsePriceTiers(gap, at("2026-12-22T12:00:00Z"))[0])).toBe(true);
    expect(isTierPriceHidden(collapsePriceTiers(raices(), at("2026-12-15T12:00:00Z"))[0])).toBe(false);
    expect(isTierPriceHidden(collapsePriceTiers(raices(), at("2027-01-10T12:00:00Z"))[0])).toBe(false);
    nextId = 900;
    expect(isTierPriceHidden(collapsePriceTiers([cat("Libre", null, null)])[0])).toBe(false);
  });

  it("save guard: simultaneous categories in one group (10K Varonil / Femenil) are rejected", () => {
    nextId = 500;
    const err = priceTierSaveError([
      cat("10K · Varonil", "10K", W.reg),
      cat("10K · Femenil", "10K", W.reg),
    ]);
    expect(err).toMatch(/^price_tier_overlap/);
  });

  it("save guard: a valid ladder and gaps pass; a middle tier without dates fails", () => {
    expect(priceTierSaveError(raices())).toBeNull();
    const gap = raices().slice(0, 3);
    gap[1].registration_opens_at = "2026-12-23T05:00:00.000Z";
    expect(priceTierSaveError(gap)).toBeNull();
    const missing = raices().slice(0, 3);
    missing[1].registration_closes_at = null;
    expect(priceTierSaveError(missing)).toMatch(/^price_tier_(missing_window|overlap)/);
  });

  it("server-shaped UTC digits ('YYYY-MM-DD HH:MM:SS') parse as UTC", () => {
    const db = raices().slice(0, 3).map((c) => ({
      ...c,
      registration_opens_at: c.registration_opens_at!.replace("T", " ").slice(0, 19),
      registration_closes_at: c.registration_closes_at!.replace("T", " ").slice(0, 19),
    }));
    expect(priceTierSaveError(db)).toBeNull();
  });
});

describe("sold-out tiers open the next one early", () => {
  const sixK = () => raices().slice(0, 3);
  const soldOut = <T extends object>(c: T, capacity = 10) => ({ ...c, capacity, sold_count: capacity });
  const inPreventa = at("2026-12-18T12:00:00Z");

  it("advances to Regular when Preventa sells out, keeping Regular's own close", () => {
    const [pre, reg, late] = sixK();
    const [item] = collapsePriceTiers([soldOut(pre), reg, late], inPreventa);
    expect(item.category.name).toBe("6K · Regular");
    expect(item.tiers!.map((t) => t.status)).toEqual(["sold_out", "open", "not_open"]);
    expect(item.tiers![1].openedEarly).toBe(true);
    expect(priceTierItemStatus(item, inPreventa)).toBe("open");
    expect(isTierPriceHidden(item)).toBe(false);
    expect(item.nextChange).toEqual({ at: reg.registration_closes_at, kind: "price_up" });
    expect(isTierOpenedEarly(reg.id, [soldOut(pre), reg, late], inPreventa)).toBe(true);
    expect(isTierOpenedEarly(late.id, [soldOut(pre), reg, late], inPreventa)).toBe(false);
  });

  it("chains when the early tier sells out too", () => {
    const [pre, reg, late] = sixK();
    const [item] = collapsePriceTiers([soldOut(pre), soldOut(reg), late], inPreventa);
    expect(item.category.name).toBe("6K · Extemporánea");
    expect(item.tiers!.map((t) => t.status)).toEqual(["sold_out", "sold_out", "open"]);
    expect(item.nextChange?.kind).toBe("closes");
  });

  it("keeps regular sold-out behavior on the last tier and before a tier opens", () => {
    const [pre, reg, late] = sixK();
    const [lastOut] = collapsePriceTiers([pre, reg, soldOut(late)], at("2027-03-02T12:00:00Z"));
    expect(lastOut.tiers!.map((t) => t.status)).toEqual(["closed", "closed", "open"]);
    // Preventa not started yet: a full capacity doesn't open Regular.
    const [before] = collapsePriceTiers([soldOut(pre), reg, late], at("2026-12-10T00:00:00Z"));
    expect(before.category.name).toBe("6K · Preventa");
    expect(isTierOpenedEarly(reg.id, [soldOut(pre), reg, late], at("2026-12-10T00:00:00Z"))).toBe(false);
  });

  it("ignores unlimited / partially sold tiers", () => {
    const [pre, reg, late] = sixK();
    const [item] = collapsePriceTiers([{ ...pre, capacity: null, sold_count: 99 }, reg, late], inPreventa);
    expect(item.category.name).toBe("6K · Preventa");
    const [partial] = collapsePriceTiers([{ ...pre, capacity: 10, sold_count: 9 }, reg, late], inPreventa);
    expect(partial.category.name).toBe("6K · Preventa");
  });
});
