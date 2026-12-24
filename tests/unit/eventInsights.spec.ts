import { describe, expect, it } from "vitest";
import {
  buildEventInsights,
  classifyInsightsField,
  declineReason,
  parseShirt,
  type InsightsRegistration,
} from "../../shared/eventInsights";
import { classifyVisit, isBotUserAgent, sanitizeCampaign } from "../../shared/eventVisits";
import { MEXICO_STATES, resolveCity, resolveState } from "../../shared/mexicoPlaces";
import { buildHighlights, groupSeries, peakWindow } from "../../client/lib/eventInsights";

const reg = (o: Partial<InsightsRegistration> = {}): InsightsRegistration => ({
  category_id: 1, confirmed: true, created_at: "2026-12-20T15:00:00.000Z", checked_in_at: null, gender: "female",
  date_of_birth: "1990-06-01", age_text: null, city: "Tulum", state: "Quintana Roo", country: null, shirt: "Dama M", blood: "O+",
  order_id: null, method: "card", paid_cents: 10000, refunded_cents: 0, fees_cents: 1000, net_cents: 9000, ...o,
});
const cat = (id: number, group: string, stage: string | null, opens_at: string | null) => ({
  id, group_key: group.toLowerCase(), group_label: group, stage, price_cents: 10000, sort_order: id, opens_at,
});
const build = (registrations: InsightsRegistration[], group: string | null = null) =>
  buildEventInsights({
    now: new Date("2026-12-24T18:00:00Z"),
    event: { start_date: "2027-03-14", timezone: "America/Cancun", location_city: "Tulum", location_state: "Quintana Roo" },
    categories: [cat(1, "6K", "Preventa", "2026-12-16T05:00:00Z"), cat(2, "6K", "Regular", "2026-12-22T05:00:00Z"), cat(3, "21K", null, null)],
    registrations,
    checkout: { started: 10, paid: 6, voucher_open: 1, not_finished: 3, failures: [] },
    visits: { since: null, total: 0, daily: [], sources: [], campaigns: [], started_since: 0, paid_since: 0 },
    asked: { location: true, shirt: true, blood: true },
    sponsor_count: 0,
    group,
  });

describe("buildEventInsights", () => {
  it("handles an event with no registrations", () => {
    const d = build([]);
    expect(d.daily).toEqual([]);
    expect(d.totals).toMatchObject({ confirmed: 0, avg_day: 0, best_day: null });
    expect(d.average_age).toBeNull();
    expect(d.pyramid).toEqual([]);
    expect(buildHighlights(d).map((h) => h.kind)).toEqual(["vouchers", "unfinished"]);
  });

  it("uses the event's local day and hour, and fills empty days", () => {
    // 03:30 UTC on the 21st = Sunday the 20th, 10:30 pm in Cancún.
    const d = build([reg({ created_at: "2026-12-21T03:30:00.000Z" })]);
    expect(d.daily.map((x) => [x.date, x.count, x.cumulative])).toEqual([
      ["2026-12-20", 1, 1], ["2026-12-21", 0, 1], ["2026-12-22", 0, 1], ["2026-12-23", 0, 1], ["2026-12-24", 0, 1],
    ]);
    expect(d.heatmap[6][22]).toBe(1);
  });

  it("counts only confirmed runners, but keeps refunded money", () => {
    const d = build([reg(), reg({ confirmed: false, refunded_cents: 10000, net_cents: -1000 })]);
    expect(d.totals.confirmed).toBe(1);
    expect(d.money).toMatchObject({ paid_cents: 20000, refunded_cents: 10000, fees_cents: 2000, net_cents: 8000 });
    expect(d.money.paid_cents - d.money.refunded_cents - d.money.fees_cents).toBe(d.money.net_cents);
    expect(d.daily.reduce((s, x) => s + x.net_cents, 0)).toBe(d.money.net_cents);
  });

  it("compares sales before and after the price change, leaving today out", () => {
    const d = build([
      reg({ created_at: "2026-12-20T15:00:00Z" }), reg({ created_at: "2026-12-20T16:00:00Z" }), reg({ created_at: "2026-12-21T15:00:00Z" }),
      reg({ category_id: 2, created_at: "2026-12-22T15:00:00Z" }),
      reg({ category_id: 2, created_at: "2026-12-24T15:00:00Z" }),
    ]);
    expect(d.stage_changes).toEqual([{ date: "2026-12-22", label: "Regular" }]);
    expect(d.stage_effect).toMatchObject({ before_per_day: 1.5, after_per_day: 0.5 });
  });

  it("filters by distance; an unknown distance shows everything", () => {
    const rows = [reg(), reg({ category_id: 3 }), reg({ category_id: 3 })];
    const d = build(rows, "21k");
    expect(d.totals.confirmed).toBe(2);
    expect(d.groups.map((g) => g.count)).toEqual([1, 2]);
    expect(d.stage_changes).toEqual([]);
    expect(build(rows, "nope")).toMatchObject({ group: null, totals: { confirmed: 3 } });
  });

  it("splits purchases, places, shirts and check-in", () => {
    const d = build([
      reg({ order_id: 7, checked_in_at: "2027-03-14T11:10:00Z" }), reg({ order_id: 7, state: "Yucatan", city: "merida", gender: "male" }),
      reg({ order_id: 8 }), reg({ state: "asdfgh", city: "zzzzqq", shirt: "no sé" }),
    ]);
    expect(d.party).toEqual({ solo: 2, pair: 2, group: 0, orders: 1 });
    expect(d.local).toEqual({ local: 2, visitors: 1 });
    expect(d.location_unidentified).toBe(1);
    expect(d.shirts.unknown).toBe(1);
    expect(d.checkin).toEqual({ checked: 1, total: 4, by_hour: [{ hour: 6, count: 1 }] });
    expect(d.pyramid).toEqual([{ key: "35-39", female: 3, male: 1, other: 0 }]);
  });
});

describe("answers", () => {
  it.each([
    ["Dama M", { cut: "Dama", size: "M" }], ["Unisex (XL)", { cut: "Unisex", size: "XL" }], ["CH", { cut: "", size: "S" }],
    ["2XL", { cut: "", size: "XXL" }], ["", null], ["no aplica", null],
  ])("shirt %s", (raw, out) => expect(parseShirt(raw)).toEqual(out));

  it("finds the fields by key or label", () => {
    expect(classifyInsightsField({ field_key: "talla_playera", label: "x" })).toBe("shirt");
    expect(classifyInsightsField({ field_key: "f1", label: "Tipo de sangre" })).toBe("blood");
    expect(classifyInsightsField({ field_key: "f2", label: "Contacto de emergencia" })).toBeNull();
  });

  it("switching payment method is not a failed payment", () => {
    expect(declineReason("superseded_by_new_checkout")).toBeNull();
    expect(declineReason("card_declined")).toBe("declined");
    expect(declineReason("insufficient_funds")).toBe("funds");
  });
});

describe("places", () => {
  it("has 32 states, each on its own tile", () => {
    expect(MEXICO_STATES).toHaveLength(32);
    expect(new Set(MEXICO_STATES.map((s) => `${s.col},${s.row}`)).size).toBe(32);
  });

  it.each([["q.r.", "ROO"], ["Quintanarro", "ROO"], ["CDMX", "CMX"], ["edo. de méxico", "MEX"], ["chiapas ", "CHP"]])("%s → %s", (raw, code) => {
    const p = resolveState({ state: raw, city: null, country: null });
    expect(p.kind === "state" && p.state.code).toBe(code);
  });

  it("does not guess", () => {
    expect(resolveState({ state: "xyz", city: null, country: null }).kind).toBe("unidentified");
    const p = resolveState({ state: "México", city: "Toluca", country: null });
    expect(p.kind === "state" && p.state.code).toBe("MEX");
    expect(resolveCity("tulum", resolveState({ state: "Quintana Roo", city: "tulum", country: null }))).toBe("Tulum");
  });
});

describe("visits", () => {
  const v = (search: string, referrer = "") => classifyVisit({ search, referrer, host: "www.triboosport.com" });
  it.each([
    ["?utm_source=IG&utm_campaign=Navidad", "", "instagram", "Navidad"],
    ["?fbclid=x", "", "facebook", ""],
    ["?fbclid=x", "https://l.instagram.com/", "instagram", ""],
    ["?gclid=x", "", "google", ""],
    ["", "https://www.google.com.mx/", "google", ""],
    ["", "", "direct", ""],
    ["", "https://triboosport.com/events", "triboo", ""],
    ["", "https://algo.mx/", "other", ""],
    ["?tsrc=whatsapp", "https://raices.triboosport.com/", "whatsapp", ""],
    ["?tsrc=<script>", "", "direct", ""],
    ["?utm_source=mi-blog", "", "other", ""],
  ])("%s from %s → %s", (search, ref, source, campaign) => expect(v(search, ref)).toEqual({ source, campaign }));

  it("drops campaigns with personal data and markup", () => {
    expect(sanitizeCampaign("ana@correo.com")).toBe("");
    expect(sanitizeCampaign("9981234567")).toBe("");
    expect(sanitizeCampaign("<b>promo</b>")).toBe("bpromob");
    expect(sanitizeCampaign({})).toBe("");
  });
  it("ignores bots", () => {
    expect(isBotUserAgent("facebookexternalhit/1.1")).toBe(true);
    expect(isBotUserAgent(undefined)).toBe(true);
    expect(isBotUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile Safari/604.1")).toBe(false);
  });
});

describe("chart helpers", () => {
  const groups = ["a", "b", "c", "d", "e"].map((k) => ({ key: k, label: k.toUpperCase(), count: 1 }));
  it("a distance keeps its color when filtered; extras share the 4th", () => {
    const all = groupSeries(groups, null);
    expect(all).toHaveLength(4);
    expect(all[3]).toMatchObject({ label: null, keys: ["d", "e"] });
    expect(groupSeries(groups, "b")[0].color).toBe(all[1].color);
    expect(groupSeries(groups, "e")).toMatchObject([{ label: "E", color: all[3].color }]);
  });
  it("peak window wraps around midnight", () => {
    const h = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
    h[0][23] = 5; h[1][0] = 5; h[2][1] = 5; h[3][22] = 5; h[4][12] = 1;
    expect(peakWindow(h)).toMatchObject({ from: 22, to: 2 });
    expect(peakWindow(h.map((r) => r.map(() => 0)))).toBeNull();
  });
});
