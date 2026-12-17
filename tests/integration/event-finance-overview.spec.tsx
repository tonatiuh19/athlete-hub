import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import "@/i18n";
import EventFinanceOverview from "@/components/staff/finance/EventFinanceOverview";
import { buildEventFinanceSummary } from "@shared/eventFinance";

const finance = (unpaid: number[] = []) =>
  buildEventFinanceSummary(
    {
      collected_cents: 8_847_836,
      collected_count: 133,
      refunded_cents: 144_810,
      refunded_count: 3,
      triboo_fee_cents: 489_492,
      processor_fee_cents: 423_436,
    },
    [
      { method: "card", count: 131, amount_cents: 8_732_275 },
      { method: "oxxo", count: 2, amount_cents: 115_561 },
    ],
    unpaid,
  );

const renderIt = (ui: React.ReactElement) => render(<MemoryRouter>{ui}</MemoryRouter>);

describe("EventFinanceOverview", () => {
  afterEach(cleanup);

  it("compact: only collected + net and a link to the payments section", () => {
    renderIt(<EventFinanceOverview variant="compact" finance={finance()} detailHref="/staff/events/1/cobros" />);
    const card = screen.getByTestId("finance-overview-compact");
    expect(within(card).getByTestId("finance-collected").textContent).toContain("88,478.36");
    expect(within(card).getByTestId("finance-net").textContent).toContain("79,349.08");
    // Plural label renders with the count (not the raw key).
    expect(card.textContent).toMatch(/133/);
    expect(card.textContent).not.toMatch(/eventFinance/);
    expect(within(card).getByRole("link").getAttribute("href")).toBe("/staff/events/1/cobros");
    expect(within(card).queryByTestId("finance-row-triboo")).toBeNull();
    expect(screen.queryByTestId("finance-unpaid-alert")).toBeNull();
  });

  it("compact without access to payments: no link", () => {
    renderIt(<EventFinanceOverview variant="compact" finance={finance()} detailHref={null} />);
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("full: every line of the breakdown, methods and the unpaid ids", () => {
    renderIt(<EventFinanceOverview variant="full" finance={finance([2303421, 2303422])} />);
    expect(screen.getByTestId("finance-row-gross").textContent).toContain("89,926.46");
    expect(screen.getByTestId("finance-row-refunded").textContent).toContain("1,448.10");
    expect(screen.getByTestId("finance-row-triboo").textContent).toContain("4,894.92");
    expect(screen.getByTestId("finance-row-processor").textContent).toContain("4,234.36");
    expect(screen.getByTestId("finance-row-net").textContent).toContain("79,349.08");
    expect(screen.getByTestId("finance-overview-full").textContent).not.toMatch(/eventFinance/);
    const alert = screen.getByTestId("finance-unpaid-alert");
    expect(alert.textContent).toContain("#2303421, #2303422");
  });
});
