import { describe, it, expect } from "vitest";
import { waiverAcceptanceCoversAll } from "../../client/utils/waiverAcceptance.js";

const sig = (waiverId: number, waiverVersion: number) => ({
  waiverId,
  waiverVersion,
  signature: "accepted",
});

describe("waiverAcceptanceCoversAll", () => {
  const waivers = [
    { id: 1, version: 2 },
    { id: 2, version: 1 },
  ];

  it("is true when every waiver is signed at its current version", () => {
    expect(waiverAcceptanceCoversAll(waivers, [sig(1, 2), sig(2, 1)])).toBe(true);
  });

  it("is false when a waiver is missing", () => {
    expect(waiverAcceptanceCoversAll(waivers, [sig(1, 2)])).toBe(false);
  });

  it("is false when the organizer published a new version", () => {
    expect(waiverAcceptanceCoversAll(waivers, [sig(1, 1), sig(2, 1)])).toBe(false);
  });

  it("is false with no signatures or no waivers", () => {
    expect(waiverAcceptanceCoversAll(waivers, null)).toBe(false);
    expect(waiverAcceptanceCoversAll([], [sig(1, 2)])).toBe(false);
  });
});
