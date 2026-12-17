import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import "@/i18n";
import EventOverviewDashboard from "@/components/staff/event-console/EventOverviewDashboard";
import { buildEventFinanceSummary } from "@shared/eventFinance";
import type { StaffEventHubSummary } from "@shared/api";
import { buildEventCommunitySummary } from "@shared/eventCommunity";

const finance = buildEventFinanceSummary(
  {
    collected_cents: 100_000,
    collected_count: 4,
    refunded_cents: 0,
    refunded_count: 0,
    triboo_fee_cents: 5_000,
    processor_fee_cents: 4_000,
  },
  [{ method: "card", count: 4, amount_cents: 100_000 }],
  [11, 12],
);

const summary = (withFinance: boolean): StaffEventHubSummary => ({
  confirmed_count: 10,
  pending_count: 2,
  cancelled_count: 0,
  checked_in_count: 0,
  revenue_cents: 100_000,
  waitlist_count: 0,
  categories: [
    { id: 1, name: "21K", capacity: 100, sold_count: 6 },
    { id: 2, name: "5K", capacity: 50, sold_count: 4 },
  ],
  community: buildEventCommunitySummary(
    [
      { gender: "female", date_of_birth: "1990-01-01", age_text: null, profile_city: null, form_city: "Tulum", form_state: "Quintana Roo", team: "Club Uno", order_id: 1 },
      { gender: "male", date_of_birth: "1980-01-01", age_text: null, profile_city: null, form_city: "Mérida", form_state: "Yucatán", team: null, order_id: 1 },
    ],
    { start_date: "2099-01-01", location_city: "Tulum", location_state: "Quintana Roo" },
  ),
  daily_registrations: [{ date: "2026-12-01", count: 3 }],
  ...(withFinance ? { finance } : {}),
});

const event = {
  title: "Carrera Test",
  start_date: "2099-01-01",
  location_city: "CDMX",
  subdomain: "test",
  slug: "test",
  status: "published",
};

const renderIt = (withFinance: boolean, organizerRole: string) =>
  render(
    <MemoryRouter>
      <EventOverviewDashboard
        eventId={7}
        event={event}
        summary={summary(withFinance)}
        accessCtx={{ isAdmin: false, organizerRole }}
      />
    </MemoryRouter>,
  );

describe("EventOverviewDashboard", () => {
  afterEach(cleanup);

  it("payment clarity: reused group payment named, OXXO vouchers neutral, methods say paid", () => {
    const clear = buildEventFinanceSummary(
      { collected_cents: 100_000, collected_count: 4, refunded_cents: 0, refunded_count: 0, triboo_fee_cents: 0, processor_fee_cents: 0 },
      [{ method: "oxxo", count: 2, amount_cents: 20_000 }],
      [
        { id: 21, name: "Noemi Flores", reason: "payment_reused" },
        { id: 22, name: "Omar Araujo", reason: "payment_reused" },
      ],
      { count: 12, amount_cents: 703_188, next_expires_at: "2026-12-20T00:05:21.000Z" },
    );
    render(
      <MemoryRouter>
        <EventOverviewDashboard
          eventId={7}
          event={event}
          summary={{ ...summary(true), pending_count: 0, finance: clear }}
          accessCtx={{ isAdmin: false, organizerRole: "owner" }}
        />
      </MemoryRouter>,
    );
    const att = screen.getByTestId("overview-attention");
    expect(within(att).queryByTestId("attention-unpaid")).toBeNull();
    const reused = within(att).getByTestId("attention-unpaidReused");
    expect(reused.textContent).toContain("Noemi Flores, Omar Araujo");
    const oxxo = within(att).getByTestId("attention-oxxoPending");
    expect(oxxo.textContent).toMatch(/12/);
    expect(oxxo.textContent).toContain("7,031.88");
    expect(screen.getByTestId("kpi-confirmed").textContent).toMatch(/12 .*OXXO/);
    expect(screen.getByTestId("money-method-oxxo").textContent).toMatch(/2 (pagados|paid)/);
    expect(screen.getByTestId("event-overview-dashboard").textContent).not.toMatch(/staffPortal\./);
  });

  it("owner: money, all quick links, countdown and attention items", () => {
    renderIt(true, "owner");
    const root = screen.getByTestId("event-overview-dashboard");
    expect(root.textContent).toContain("1,000");
    expect(root.textContent).not.toMatch(/staffPortal\./);
    for (const k of ["regs", "export", "checkin", "notify", "edit"]) {
      expect(screen.getByTestId(`overview-link-${k}`)).toBeTruthy();
    }
    expect(screen.getByTestId("overview-link-checkin").getAttribute("href")).toBe(
      "/staff/events/7/ops?tab=checkin",
    );
    expect(screen.getByTestId("event-countdown").textContent).toMatch(/\d/);
    expect(screen.getAllByTestId("overview-distance")).toHaveLength(2);
    const att = screen.getByTestId("overview-attention");
    expect(within(att).getByTestId("attention-unpaid")).toBeTruthy();
    expect(within(att).getByTestId("attention-pending")).toBeTruthy();
    expect(screen.getByTestId("overview-money")).toBeTruthy();
    expect(screen.getByTestId("mini-avgTicket").textContent).toContain("$250");
    expect(screen.getByTestId("overview-trend")).toBeTruthy();
    expect(screen.getByTestId("hero-share")).toBeTruthy();
    expect(screen.getByTestId("hero-milestones").textContent).toMatch(/Carrera en|Race in/);
    expect(screen.getByTestId("community-female").textContent).toContain("50%");
    expect(screen.getByTestId("community-local").textContent).toContain("50%");
    expect(screen.getByTestId("community-teams").textContent).toContain("Club Uno");
    expect(screen.getByTestId("community-groups").textContent).toContain("1");
  });

  it("role without finance: same layout, no money, links filtered", () => {
    renderIt(false, "timing");
    const root = screen.getByTestId("event-overview-dashboard");
    expect(root.textContent).not.toContain("1,000");
    expect(screen.queryByTestId("attention-unpaid")).toBeNull();
    expect(screen.queryByTestId("overview-money")).toBeNull();
    expect(screen.queryByTestId("mini-avgTicket")).toBeNull();
    expect(screen.queryByTestId("mini-refunded")).toBeNull();
    expect(screen.queryByTestId("overview-link-edit")).toBeNull();
    expect(screen.queryByTestId("overview-link-notify")).toBeNull();
    expect(root.textContent).not.toMatch(/staffPortal\./);
  });
});


describe("subdomain links (disabled for now)", () => {
  afterEach(cleanup);
  it("hides 'Copiar link del evento' and keeps the URL out of the social post", () => {
    renderIt(true, "owner");
    expect(screen.queryByText(/Copiar link del evento|Copy event link/)).toBeNull();
    expect(screen.getByTestId("hero-share").getAttribute("title")).not.toMatch(/triboosport\.com/);
  });
});
