import { describe, expect, it } from "vitest";
import {
  ageOn,
  buildEventCommunitySummary,
  canonicalPlace,
  classifyCommunityField,
  type CommunityRow,
} from "@shared/eventCommunity";
import { nextMilestones } from "@/utils/eventOverview";

const row = (over: Partial<CommunityRow> = {}): CommunityRow => ({
  gender: "female",
  date_of_birth: "1990-06-15",
  age_text: null,
  profile_city: null,
  form_city: null,
  form_state: null,
  team: null,
  order_id: null,
  ...over,
});
const event = { start_date: "2027-03-14", location_city: "Tulum", location_state: "Quintana Roo" };

describe("eventCommunity", () => {
  it("age is measured on race day", () => {
    expect(ageOn("1990-03-15", "2027-03-14")).toBe(36);
    expect(ageOn("1990-03-14", "2027-03-14")).toBe(37);
  });

  it("normalizes typed places (accents, case, aliases, state 'México')", () => {
    expect(canonicalPlace("  quintana ROO ")?.label).toBe("Quintana Roo");
    expect(canonicalPlace("Q. Roo")?.label).toBe("Quintana Roo");
    expect(canonicalPlace("cdmx")?.label).toBe("Ciudad de México");
    expect(canonicalPlace("Mexico", "state")?.label).toBe("Estado de México");
    expect(canonicalPlace("México", "city")?.label).toBe("México");
    expect(canonicalPlace("N/A")).toBeNull();
  });

  it("detects city / state / age / team questions, but not birth state", () => {
    expect(classifyCommunityField({ field_key: "ciudad", label: "Ciudad" })).toBe("city");
    expect(classifyCommunityField({ field_key: "estado", label: "Estado" })).toBe("state");
    expect(classifyCommunityField({ field_key: "estado_de_procedencia", label: "Estado de procedencia" })).toBe("state");
    expect(classifyCommunityField({ field_key: "estado_de_nacimiento", label: "Estado de nacimiento" })).toBeNull();
    expect(classifyCommunityField({ field_key: "edad", label: "Edad" })).toBe("age");
    expect(classifyCommunityField({ field_key: "club", label: "Club" })).toBe("team");
    expect(classifyCommunityField({ field_key: "equipo", label: "¿Equipo?" })).toBe("team");
    expect(classifyCommunityField({ field_key: "tipo_de_sangre", label: "Tipo de sangre" })).toBeNull();
  });

  it("aggregates gender, ages, origin, teams and groups", () => {
    const s = buildEventCommunitySummary(
      [
        row({ form_state: "Quintana Roo", form_city: "tulum", order_id: 1, team: "Runners MX" }),
        row({ gender: "male", form_state: "q roo", order_id: 1, team: "runners mx" }),
        row({ gender: "male", date_of_birth: null, age_text: "52 años", form_state: "Tabasco" }),
        row({ gender: null, date_of_birth: null, order_id: 2 }),
      ],
      event,
    );
    expect(s.total).toBe(4);
    expect(s.gender).toEqual({ female: 1, male: 2, other: 0, unknown: 1 });
    expect(s.age_groups.find((a) => a.key === "30_39")?.count).toBe(2);
    expect(s.age_groups.find((a) => a.key === "50_59")?.count).toBe(1);
    expect(s.age_unknown).toBe(1);
    expect(s.top_states[0]).toEqual({ name: "Quintana Roo", count: 2 });
    expect(s.local_count).toBe(2);
    expect(s.visitor_count).toBe(1);
    expect(s.location_unknown).toBe(1);
    expect(s.teams).toEqual([{ name: "Runners Mx", count: 2 }]);
    expect(s.group_orders).toBe(1);
    expect(s.runners_in_groups).toBe(2);
  });
});

describe("nextMilestones", () => {
  it("current stage end, registration close and race, soonest first", () => {
    const now = new Date("2026-12-17T12:00:00Z");
    const cats = [
      { id: 1, name: "21K · Preventa", capacity: null, sold_count: 1, price_group: "21K", registration_closes_at: "2026-12-21T04:59:59Z" },
      { id: 2, name: "21K · Regular", capacity: null, sold_count: 0, price_group: "21K", registration_closes_at: "2027-03-01T04:59:59Z" },
      { id: 3, name: "21K · Extemporánea", capacity: null, sold_count: 0, price_group: "21K", registration_closes_at: "2027-03-06T04:59:59Z" },
    ];
    const m = nextMilestones({ categories: cats, registrationClosesAt: "2027-03-06T04:59:00Z", startDate: "2027-03-14T13:00:00Z" }, now, 3);
    expect(m.map((x) => x.kind)).toEqual(["stageEnds", "registrationCloses", "race"]);
    expect(m[0].label).toBe("Preventa");
    expect(m[0].days).toBe(4);
  });

  it("skips past dates", () => {
    const m = nextMilestones({ categories: [], registrationClosesAt: "2020-01-01T00:00:00Z", startDate: "2020-02-01" }, new Date("2026-12-17T00:00:00Z"));
    expect(m).toEqual([]);
  });
});
