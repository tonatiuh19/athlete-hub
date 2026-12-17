import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { configureStore } from "@reduxjs/toolkit";
import { Provider } from "react-redux";
import "@/i18n";
import staffPortalReducer from "@/store/slices/staffPortalSlice";
import PayoutDepositCalendar from "@/components/staff/payouts/PayoutDepositCalendar";
import { buildPayoutCalendar, type PayoutCalendarResponse } from "@shared/payoutCalendar";

const sec = (d: Date) => Math.floor(d.getTime() / 1000);
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000);

function renderWith(cal: PayoutCalendarResponse) {
  const base = configureStore({ reducer: { staffPortal: staffPortalReducer } }).getState();
  const store = configureStore({
    reducer: { staffPortal: staffPortalReducer },
    preloadedState: { staffPortal: { ...base.staffPortal, payoutCalendar: cal } },
  });
  return render(
    <Provider store={store}>
      <PayoutDepositCalendar />
    </Provider>,
  );
}

describe("PayoutDepositCalendar", () => {
  afterEach(cleanup);

  it("shows next deposit, upcoming list with events, past deposits, explainer and OXXO note", () => {
    const cal = buildPayoutCalendar({
      schedule: { interval: "daily", delay_days: 7, weekly_anchor: null, monthly_anchor: null },
      currency: "mxn",
      pending: [{ available_on: sec(inDays(4)), net_cents: 43_000, event_id: 1, title: "Raíces del Sol" }],
      payouts: [
        { arrival_date: sec(inDays(-5)), amount_cents: 88_000, status: "paid", events: [{ event_id: 1, title: "Raíces del Sol", amount_cents: 88_000 }] },
      ],
    });
    renderWith(cal);
    expect(screen.getByTestId("payout-next").textContent).toContain("430");
    const upcoming = screen.getByTestId("payout-upcoming");
    expect(upcoming.textContent).toContain("Raíces del Sol");
    expect(screen.getByTestId("payout-past").textContent).toContain("880");
    expect(screen.getByTestId("payout-explainer").textContent).toMatch(/7/);
    expect(screen.getByTestId("payout-oxxo-note")).toBeTruthy();
    expect(screen.getByTestId("payout-calendar").textContent).not.toMatch(/staffPortal\./);
  });

  it("tapping a deposit day in the grid shows its breakdown", () => {
    const day = inDays(4);
    const cal = buildPayoutCalendar({
      schedule: null,
      currency: "mxn",
      pending: [{ available_on: sec(day), net_cents: 43_000, event_id: 1, title: "Raíces del Sol" }],
      payouts: [],
    });
    renderWith(cal);
    const cell = screen.getByTestId(`payout-day-${cal.days[0].date}`);
    fireEvent.click(cell);
    expect(screen.getByTestId("payout-selected-day").textContent).toContain("Raíces del Sol");
  });

  it("explains when there is no bank account yet", () => {
    renderWith({ ...buildPayoutCalendar({ schedule: null, currency: "mxn", pending: [], payouts: [] }), available: false, reason: "no_account" });
    expect(screen.getByTestId("payout-calendar-unavailable").textContent).not.toMatch(/staffPortal\./);
  });
});
