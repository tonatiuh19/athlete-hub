import { describe, expect, it } from "vitest";
import {
  getPaidRegistrationWindowError,
  getEventLifecycleEndMs,
  hasEventDayPassed,
} from "../../shared/eventLifecycle";
import { getRegistrationWindowStatus } from "../../client/utils/eventRegistrationWindow";
import { MARKETPLACE_AUTO_DEACTIVATE_SQL } from "../../server/eventLifecycle";

describe("eventLifecycle", () => {
  it("ends at UTC end of calendar day for start_date", () => {
    const end = getEventLifecycleEndMs("2026-07-20T15:00:00.000Z");
    expect(end).toBe(Date.UTC(2026, 6, 20, 23, 59, 59, 999));
  });

  it("prefers end_date when present", () => {
    const end = getEventLifecycleEndMs(
      "2026-07-20T15:00:00.000Z",
      "2026-07-22T08:00:00.000Z",
    );
    expect(end).toBe(Date.UTC(2026, 6, 22, 23, 59, 59, 999));
  });

  it("hasEventDayPassed is false during event day", () => {
    const during = Date.UTC(2026, 6, 20, 12, 0, 0, 0);
    expect(hasEventDayPassed("2026-07-20T10:00:00.000Z", null, during)).toBe(
      false,
    );
  });

  it("hasEventDayPassed is true after event day", () => {
    const after = Date.UTC(2026, 6, 21, 0, 0, 0, 0);
    expect(hasEventDayPassed("2026-07-20T10:00:00.000Z", null, after)).toBe(
      true,
    );
  });

  it("hasEventDayPassed is false at last ms of event day", () => {
    const lastMs = Date.UTC(2026, 6, 20, 23, 59, 59, 999);
    expect(hasEventDayPassed("2026-07-20T10:00:00.000Z", null, lastMs)).toBe(
      false,
    );
  });

  it("multi-day event stays open until end_date day finishes", () => {
    const mid = Date.UTC(2026, 6, 21, 12, 0, 0, 0);
    expect(
      hasEventDayPassed(
        "2026-07-20T10:00:00.000Z",
        "2026-07-22T08:00:00.000Z",
        mid,
      ),
    ).toBe(false);
    const after = Date.UTC(2026, 6, 23, 0, 0, 0, 0);
    expect(
      hasEventDayPassed(
        "2026-07-20T10:00:00.000Z",
        "2026-07-22T08:00:00.000Z",
        after,
      ),
    ).toBe(true);
  });

  it("exports marketplace SQL predicate for list hygiene", () => {
    expect(MARKETPLACE_AUTO_DEACTIVATE_SQL).toContain(
      "auto_deactivate_after_event",
    );
    expect(MARKETPLACE_AUTO_DEACTIVATE_SQL).toContain("UTC_DATE()");
  });
});

describe("getRegistrationWindowStatus past event", () => {
  it("closes registration after event day even without closes_at", () => {
    const after = Date.UTC(2026, 6, 21, 0, 0, 0, 0);
    const status = getRegistrationWindowStatus(
      {
        start_date: "2026-07-20T10:00:00.000Z",
        end_date: null as unknown as undefined,
        registration_opens_at: null,
        registration_closes_at: null,
      },
      after,
    );
    expect(status).toBe("closed");
  });

  it("stays open before event day when window is open", () => {
    const during = Date.UTC(2026, 6, 19, 12, 0, 0, 0);
    const status = getRegistrationWindowStatus(
      {
        start_date: "2026-07-20T10:00:00.000Z",
        registration_opens_at: "2026-01-01T00:00:00.000Z",
        registration_closes_at: null,
      },
      during,
    );
    expect(status).toBe("open");
  });

  it("respects explicit closes_at before event day", () => {
    const mid = Date.UTC(2026, 6, 10, 12, 0, 0, 0);
    const status = getRegistrationWindowStatus(
      {
        start_date: "2026-07-20T10:00:00.000Z",
        registration_opens_at: "2026-01-01T00:00:00.000Z",
        registration_closes_at: "2026-07-05T00:00:00.000Z",
      },
      mid,
    );
    expect(status).toBe("closed");
  });
});

describe("getPaidRegistrationWindowError (money already received)", () => {
  // Raíces del Sol, Dec 2026: vouchers issued on the last Preventa day, cash landed two days later.
  const event = {
    registration_opens_at: "2026-12-16T05:00:00Z",
    registration_closes_at: "2027-03-06T04:59:00Z",
    start_date: "2027-03-14T11:00:00Z",
  };
  const preventa = {
    registration_opens_at: "2026-12-16T05:00:00Z",
    registration_closes_at: "2026-12-22T05:00:00Z",
  };
  const paidMs = Date.parse("2026-12-24T01:54:00Z");
  const inWindow = "2026-12-21T06:01:38Z";

  it("honours an OXXO / SPEI checkout started before the stage closed", () => {
    for (const methodType of ["oxxo", "spei"]) {
      expect(getPaidRegistrationWindowError(event, preventa, { methodType, startedAt: inWindow }, paidMs)).toBeNull();
    }
  });
  it("honours it when the whole event closed registration in between", () => {
    const closed = { ...event, registration_closes_at: "2026-12-22T05:00:00Z" };
    expect(getPaidRegistrationWindowError(closed, preventa, { methodType: "oxxo", startedAt: inWindow }, paidMs)).toBeNull();
  });
  it("still rejects a checkout started after closing, a card, or one with no start date", () => {
    const code = (p: { methodType: string | null; startedAt: string | null }) =>
      getPaidRegistrationWindowError(event, preventa, p, paidMs)?.code;
    expect(code({ methodType: "oxxo", startedAt: "2026-12-22T05:00:01Z" })).toBe("registration_closed");
    expect(code({ methodType: "card", startedAt: inWindow })).toBe("registration_closed");
    expect(code({ methodType: "oxxo", startedAt: null })).toBe("registration_closed");
  });
  it("honours any payment whose Pay click the server recorded in time (slow bank approval)", () => {
    const code = (payStartedAt: string) =>
      getPaidRegistrationWindowError(event, preventa, { methodType: "card", startedAt: inWindow, payStartedAt }, paidMs)?.code;
    expect(code("2026-12-22T04:59:58Z")).toBeUndefined();
    expect(code("2026-12-22T05:00:01Z")).toBe("registration_closed");
  });
  it("still rejects when the event already took place", () => {
    expect(
      getPaidRegistrationWindowError(event, preventa, { methodType: "oxxo", startedAt: inWindow }, Date.parse("2027-03-20T00:00:00Z"))?.code,
    ).toBe("registration_closed_event_passed");
  });
});
