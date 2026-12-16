import { describe, it, expect } from "vitest";
import {
  eligibilityConflictMessage,
  findProfileChangeEligibilityConflicts,
} from "../../shared/categoryEligibility";

const womenOnly = {
  registration_id: 1,
  event_title: "Carrera Rosa",
  category_name: "5K Femenil",
  event_start_date: "2027-03-14",
  gender_restriction: "female",
  min_age: null,
  max_age: null,
};
const youth = {
  registration_id: 2,
  event_title: "Trail Juvenil",
  category_name: "10K 18-29",
  event_start_date: "2027-03-14",
  gender_restriction: "any",
  min_age: 18,
  max_age: 29,
};

describe("findProfileChangeEligibilityConflicts", () => {
  const current = { gender: "female", date_of_birth: "2000-05-01" };

  it("blocks a gender change that breaks a women-only registration", () => {
    const out = findProfileChangeEligibilityConflicts([womenOnly, youth], current, {
      ...current,
      gender: "male",
    });
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ registration_id: 1, reason: "gender", gender_restriction: "female" });
    expect(eligibilityConflictMessage(out[0], "es")).toContain("Carrera Rosa");
    expect(eligibilityConflictMessage(out[0], "es")).toContain("5K Femenil");
    expect(eligibilityConflictMessage(out[0], "es")).toContain("organizador");
  });

  it("blocks a DOB change that puts the athlete outside the age range on race day", () => {
    const out = findProfileChangeEligibilityConflicts([youth], current, {
      ...current,
      date_of_birth: "1990-01-01",
    });
    expect(out.map((c) => [c.registration_id, c.reason])).toEqual([[2, "age"]]);
    expect(eligibilityConflictMessage(out[0], "en")).toContain("ages 18–29");
  });

  it("blocks clearing the DOB when a category has age rules", () => {
    const out = findProfileChangeEligibilityConflicts([youth], current, { ...current, date_of_birth: null });
    expect(out[0]?.reason).toBe("missing_profile");
  });

  it("allows changes that keep eligibility, unrelated changes and legacy out-of-rule registrations", () => {
    expect(
      findProfileChangeEligibilityConflicts([youth], current, { ...current, date_of_birth: "2001-01-01" }),
    ).toEqual([]);
    expect(findProfileChangeEligibilityConflicts([womenOnly, youth], current, { ...current })).toEqual([]);
    // Already ineligible before (e.g. staff override) → not re-flagged
    const legacy = { gender: "male", date_of_birth: "2000-05-01" };
    expect(
      findProfileChangeEligibilityConflicts([womenOnly], legacy, { ...legacy, date_of_birth: "2000-06-01" }),
    ).toEqual([]);
  });

  it("treats a Date and the same YYYY-MM-DD as unchanged", () => {
    expect(
      findProfileChangeEligibilityConflicts(
        [youth],
        { gender: "female", date_of_birth: new Date("1990-01-01T00:00:00Z") },
        { gender: "female", date_of_birth: "1990-01-01" },
      ),
    ).toEqual([]);
  });
});
