import { describe, expect, it } from "vitest";
import { formatEventDateTimeRange } from "@/utils/eventDateDisplay";

const TZ = "America/Mexico_City";

describe("formatEventDateTimeRange", () => {
  it("shows only the end time for same-day events", () => {
    const label = formatEventDateTimeRange(
      "2027-05-01T14:00:00Z",
      "2027-05-02T02:00:00Z",
      "es",
      TZ,
    );
    expect(label).toMatch(/1 (de )?may/i);
    expect(label).not.toMatch(/2 (de )?may/i);
  });

  it("includes the end date for multi-day events", () => {
    const label = formatEventDateTimeRange(
      "2027-05-01T14:00:00Z",
      "2027-06-02T02:00:00Z",
      "es",
      TZ,
    );
    expect(label).toMatch(/1 (de )?may/i);
    expect(label).toMatch(/1 (de )?jun/i);
  });
});
