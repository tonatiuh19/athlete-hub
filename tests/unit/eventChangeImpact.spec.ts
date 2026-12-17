import { describe, expect, it } from "vitest";
import {
  defaultNotifyAthletes,
  diffCategoryPatch,
  diffEventSnapshot,
  evaluateCategoryChangeBlocks,
  evaluateEventChangeBlocks,
  normalizeChangeDateTime,
  summarizeAffected,
  type CategoryChangeSnapshot,
  type ChangeRegistrant,
  type EventChangeSnapshot,
} from "@shared/eventChangeImpact";

const event: EventChangeSnapshot = {
  title: "Raíces del Sol",
  sport_type_id: 1,
  start_date: "2027-02-14 13:00:00",
  end_date: null,
  registration_opens_at: "2026-11-01 06:00:00",
  registration_closes_at: "2027-02-10 05:59:59",
  location_name: "Parque del Jaguar",
  location_city: "Tulum",
  location_state: "Quintana Roo",
  location_lat: 20.1875164,
  location_lng: -87.4435747,
};

const cat: CategoryChangeSnapshot = {
  id: 10,
  name: "10K",
  price_cents: 55000,
  min_age: 14,
  max_age: null,
  gender_restriction: "any",
  distance_km: 10,
  is_active: true,
  registration_opens_at: null,
  registration_closes_at: "2027-02-10 05:59:59",
};

function reg(id: number, dob: string | null, gender: string | null, status: ChangeRegistrant["status"] = "confirmed"): ChangeRegistrant {
  return {
    registration_id: id,
    athlete_id: 100 + id,
    category_id: 10,
    status,
    first_name: "Atleta",
    last_name: String(id).padStart(3, "0"),
    date_of_birth: dob,
    gender,
  };
}

const NOW = "2026-12-16 18:00:00";

describe("diffEventSnapshot", () => {
  it("returns no changes for identical snapshots (seconds / ISO noise ignored)", () => {
    expect(
      diffEventSnapshot(event, {
        ...event,
        start_date: "2027-02-14T13:00:00.000Z",
        registration_closes_at: "2027-02-10 05:59:00",
        location_lat: 20.18751641,
      }),
    ).toEqual([]);
  });

  it("detects time, location and coordinates changes old → new", () => {
    const changes = diffEventSnapshot(event, {
      ...event,
      start_date: "2027-02-14 14:30:00",
      location_name: "Cenote Dos Ojos",
      location_lat: 20.32,
    });
    expect(changes.map((c) => c.field)).toEqual(["start_date", "location_name", "location_coords"]);
    expect(changes[0]).toMatchObject({ old: "2027-02-14 13:00:00", new: "2027-02-14 14:30:00", kind: "datetime" });
    expect(defaultNotifyAthletes(changes)).toBe(true);
  });

  it("title / sport / registration window changes do not notify by default", () => {
    const changes = diffEventSnapshot(event, {
      ...event,
      title: "Raíces del Sol 2027",
      sport_type_id: 2,
      registration_closes_at: "2027-02-12 05:59:59",
    });
    expect(changes.map((c) => c.field)).toEqual(["title", "sport_type_id", "registration_closes_at"]);
    expect(defaultNotifyAthletes(changes)).toBe(false);
  });
});

describe("evaluateEventChangeBlocks", () => {
  const base = { prev: event, categories: [cat], nowUtc: NOW };

  it("never blocks when there are no confirmed registrations", () => {
    expect(
      evaluateEventChangeBlocks({
        ...base,
        next: { ...event, start_date: "2026-01-01 10:00:00" },
        registrants: [reg(1, "1990-01-01", "female", "pending_payment")],
      }),
    ).toEqual([]);
  });

  it("blocks a start date in the past and before registration / stage close", () => {
    const blocks = evaluateEventChangeBlocks({
      ...base,
      next: { ...event, start_date: "2026-12-01 10:00:00" },
      registrants: [reg(1, "1990-01-01", "female")],
    });
    expect(blocks.map((b) => b.code)).toEqual([
      "event_start_in_past",
      "event_start_before_registration_close",
      "event_start_before_category_close",
    ]);
  });

  it("age is evaluated on the NEW start date: a later start can push an athlete over max_age", () => {
    const capped = { ...cat, max_age: 35 };
    const registrants = [reg(1, "1991-03-01", "female"), reg(2, "1995-01-01", "male")];
    // 35 on 2027-02-14, 36 on 2027-03-15
    const blocks = evaluateEventChangeBlocks({
      ...base,
      categories: [capped],
      next: { ...event, start_date: "2027-03-15 13:00:00" },
      registrants,
    });
    expect(blocks).toEqual([
      expect.objectContaining({ code: "event_start_excludes_registrants", count: 1, category_id: 10 }),
    ]);
  });

  it("an unchanged start date never re-blocks a past event (e.g. renaming after it ran)", () => {
    expect(
      evaluateEventChangeBlocks({
        ...base,
        prev: { ...event, start_date: "2026-01-01 10:00:00", registration_closes_at: null },
        next: { ...event, start_date: "2026-01-01 10:00:00", registration_closes_at: null, title: "x" },
        registrants: [reg(1, "1990-01-01", "female")],
      }),
    ).toEqual([]);
  });
});

describe("category rules", () => {
  it("diffs only the fields the patch changes", () => {
    expect(diffCategoryPatch(cat, { name: "10K", price_cents: 55000, min_age: 14 }, false)).toEqual([]);
    expect(diffCategoryPatch(cat, { max_age: 40 }, false)).toEqual([
      expect.objectContaining({ field: "category_max_age", old: null, new: "40", category_name: "10K" }),
    ]);
    expect(diffCategoryPatch(cat, {}, true)[0].field).toBe("category_deleted");
  });

  it("(a) delete / deactivate is blocked with confirmed registrants only", () => {
    const run = (registrants: ChangeRegistrant[], isDelete: boolean, is_active?: boolean) =>
      evaluateCategoryChangeBlocks({
        category: cat,
        patch: is_active === undefined ? {} : { is_active },
        isDelete,
        registrants,
        eventStart: event.start_date!,
      }).map((b) => b.code);
    expect(run([reg(1, "1990-01-01", "female")], true)).toEqual(["category_has_registrants"]);
    expect(run([reg(1, "1990-01-01", "female")], false, false)).toEqual(["category_has_registrants"]);
    expect(run([reg(1, "1990-01-01", "female", "pending_payment")], true)).toEqual([]);
  });

  it("(b) tightening rules blocks only when a confirmed registrant becomes ineligible", () => {
    const registrants = [reg(1, "2010-06-01", "female"), reg(2, "1990-01-01", "male")];
    const blocks = (patch: Parameters<typeof evaluateCategoryChangeBlocks>[0]["patch"]) =>
      evaluateCategoryChangeBlocks({ category: cat, patch, isDelete: false, registrants, eventStart: event.start_date! });
    // 16 years old on start → min_age 18 excludes athlete 1
    expect(blocks({ min_age: 18 })).toEqual([
      expect.objectContaining({ code: "category_rules_exclude_registrants", count: 1 }),
    ]);
    expect(blocks({ gender_restriction: "female" })[0].code).toBe("category_rules_exclude_registrants");
    expect(blocks({ max_age: 60 })).toEqual([]);
    // Missing DOB was never verifiable — not counted as "made ineligible".
    expect(
      evaluateCategoryChangeBlocks({
        category: { ...cat, min_age: null },
        patch: { min_age: 18 },
        isDelete: false,
        registrants: [reg(3, null, null)],
        eventStart: event.start_date!,
      }),
    ).toEqual([]);
  });

  it("(c) price change blocked once there are sales; untouched tiers stay editable", () => {
    const run = (registrants: ChangeRegistrant[]) =>
      evaluateCategoryChangeBlocks({
        category: cat,
        patch: { price_cents: 60000 },
        isDelete: false,
        registrants,
        eventStart: event.start_date!,
      }).map((b) => b.code);
    expect(run([reg(1, "1990-01-01", "female", "pending_payment")])).toEqual(["category_price_has_sales"]);
    expect(run([])).toEqual([]);
  });
});

describe("summarizeAffected", () => {
  it("counts confirmed vs pending and samples the first 20 names + remainder", () => {
    const regs = Array.from({ length: 25 }, (_, i) => reg(i + 1, "1990-01-01", "female"));
    regs.push(reg(99, "1990-01-01", "female", "pending_payment"));
    const s = summarizeAffected(regs);
    expect(s).toMatchObject({ confirmed: 25, pending: 1, confirmed_athletes: 25, more: 5 });
    expect(s.sample).toHaveLength(20);
    expect(s.sample[0]).toBe("Atleta 001");
  });
});

describe("normalizeChangeDateTime", () => {
  it("accepts Date, ISO and wall strings", () => {
    expect(normalizeChangeDateTime(new Date("2027-02-14T13:00:00Z"))).toBe("2027-02-14 13:00:00");
    expect(normalizeChangeDateTime("2027-02-14T13:00")).toBe("2027-02-14 13:00:00");
    expect(normalizeChangeDateTime("")).toBeNull();
  });
});
