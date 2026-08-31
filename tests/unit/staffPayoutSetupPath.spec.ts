import { describe, expect, it } from "vitest";
import { canAccessStaffPayouts, staffPayoutSetupPath } from "@/utils/staffNav";

describe("canAccessStaffPayouts", () => {
  it("denies admins (organizer-only JWT routes)", () => {
    expect(canAccessStaffPayouts(true, "owner")).toBe(false);
  });

  it("allows owner / organizer / finance", () => {
    expect(canAccessStaffPayouts(false, "owner")).toBe(true);
    expect(canAccessStaffPayouts(false, "organizer")).toBe(true);
    expect(canAccessStaffPayouts(false, "finance")).toBe(true);
  });

  it("denies sellers and missing roles", () => {
    expect(canAccessStaffPayouts(false, "seller")).toBe(false);
    expect(canAccessStaffPayouts(false, undefined)).toBe(false);
  });
});

describe("staffPayoutSetupPath", () => {
  it("sends admins to organizers (avoids /staff/payouts 401 cascade)", () => {
    expect(staffPayoutSetupPath(true)).toBe("/staff/people?tab=organizers");
  });

  it("deep-links admins to a specific organizer when id is known", () => {
    expect(staffPayoutSetupPath(true, 42)).toBe(
      "/staff/people?tab=organizers&organizerId=42",
    );
  });

  it("sends organizers to self-serve payouts", () => {
    expect(staffPayoutSetupPath(false)).toBe("/staff/payouts");
    expect(staffPayoutSetupPath(false, 42)).toBe("/staff/payouts");
  });
});
