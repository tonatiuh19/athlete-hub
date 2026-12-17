/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import EventOverviewSkeleton, { EventConsoleIdentityCardSkeleton } from "@/components/staff/event-console/EventOverviewSkeleton";

describe("Resumen skeletons", () => {
  afterEach(cleanup);

  it("mirrors the dashboard: money panel only for finance roles", () => {
    const { container, rerender } = render(<EventOverviewSkeleton withFinance />);
    expect(screen.getByTestId("event-overview-skeleton").getAttribute("aria-busy")).toBe("true");
    const panelsWithMoney = container.querySelectorAll(".rounded-2xl.border").length;
    rerender(<EventOverviewSkeleton withFinance={false} />);
    expect(container.querySelectorAll(".rounded-2xl.border").length).toBeLessThan(panelsWithMoney);
  });

  it("sidebar card skeleton renders on the dark brand surface", () => {
    render(<EventConsoleIdentityCardSkeleton />);
    expect(screen.getByTestId("console-identity-skeleton").className).toContain("bg-triboo-black");
  });
});
