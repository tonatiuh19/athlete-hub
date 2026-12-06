/**
 * @vitest-environment jsdom
 */
import { act, fireEvent, render, screen } from "@testing-library/react";
import { configureStore } from "@reduxjs/toolkit";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EventListItem } from "@shared/api";
import i18n from "@/i18n";
import EventTileCard, { CLOSING_SOON_DAYS, isClosingSoon } from "@/components/events/EventTileCard";
import HomeEventRow from "@/components/home/HomeEventRow";
import HomeSportRow from "@/components/home/HomeSportRow";
import SearchPill from "@/components/search/SearchPill";
import globalSearchReducer from "@/store/slices/globalSearchSlice";

const DAY = 86_400_000;
const ev = (over: Partial<EventListItem> = {}): EventListItem => ({
  id: 1,
  slug: "carrera",
  title: "Carrera 10K",
  start_date: new Date(Date.now() + 20 * DAY).toISOString(),
  location_city: "Mérida",
  location_state: "Yucatán",
  location_country: "MX",
  registration_count: 0,
  sport_slug: "running",
  sport_name: "Running",
  organizer_name: "Org",
  organizer_slug: "org",
  from_price_cents: 32700,
  ...over,
});

function wrap(ui: React.ReactNode) {
  const store = configureStore({ reducer: { globalSearch: globalSearchReducer } });
  return { store, ...render(<Provider store={store}><MemoryRouter>{ui}</MemoryRouter></Provider>) };
}

class IO {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
}
(globalThis as unknown as { IntersectionObserver: unknown }).IntersectionObserver = IO;

/** Advance fake timers one tick at a time so React re-renders between them. */
function tick(ms: number, steps = 1) {
  for (let i = 0; i < steps; i += 1) act(() => void vi.advanceTimersByTime(ms));
}

beforeEach(async () => {
  await i18n.changeLanguage("es");
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} }),
  });
});
afterEach(() => {
  vi.useRealTimers();
});

describe("isClosingSoon", () => {
  const now = Date.now();
  it.each([
    [undefined, false],
    [new Date(now - DAY).toISOString(), false], // already closed
    [new Date(now + DAY).toISOString(), true],
    [new Date(now + CLOSING_SOON_DAYS * DAY - 60_000).toISOString(), true],
    [new Date(now + CLOSING_SOON_DAYS * DAY + 60_000).toISOString(), false],
    ["not-a-date", false],
  ])("%s → %s", (closes, expected) => {
    expect(isClosingSoon(ev({ registration_closes_at: closes }), now)).toBe(expected);
  });
});

describe("EventTileCard", () => {
  it("shows title, date · city, price and links to the event", () => {
    wrap(<EventTileCard event={ev()} />);
    const link = screen.getByRole("link");
    expect(link.getAttribute("href")).toBe("/events/carrera");
    expect(screen.getByText("Carrera 10K")).toBeTruthy();
    expect(screen.getByText(/Mérida, Yucatán/)).toBeTruthy();
    expect(link.textContent).toMatch(/Desde\s*\$327\s*MXN/);
  });

  it("closing-soon badge wins over featured; free and unknown prices", () => {
    const { rerender } = wrap(
      <EventTileCard event={ev({ featured: true, registration_closes_at: new Date(Date.now() + DAY).toISOString() })} />,
    );
    expect(screen.getByText("Cierran pronto")).toBeTruthy();
    expect(screen.queryByText("Destacado")).toBeNull();
    rerender(<Provider store={configureStore({ reducer: { globalSearch: globalSearchReducer } })}><MemoryRouter><EventTileCard event={ev({ from_price_cents: 0 })} /></MemoryRouter></Provider>);
    expect(screen.getByText("Gratis")).toBeTruthy();
    rerender(<Provider store={configureStore({ reducer: { globalSearch: globalSearchReducer } })}><MemoryRouter><EventTileCard event={ev({ from_price_cents: null })} /></MemoryRouter></Provider>);
    expect(screen.getByText("Ver detalles")).toBeTruthy();
  });
});

describe("home rows", () => {
  it("HomeEventRow hides itself when empty and not loading", () => {
    const { container } = wrap(<HomeEventRow title="Destacados" events={[]} />);
    expect(container.textContent).toBe("");
  });

  it("HomeEventRow renders cards + Ver todos link", () => {
    wrap(<HomeEventRow title="Destacados" events={[ev(), ev({ slug: "b", title: "Trail B" })]} viewAllHref="/events?x=1" />);
    expect(screen.getByRole("heading", { name: "Destacados" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /Ver todos/ }).getAttribute("href")).toBe("/events?x=1");
    expect(screen.getByText("Trail B")).toBeTruthy();
  });

  it("HomeSportRow hides with a single sport (would repeat the rows above)", () => {
    const { container } = wrap(<HomeSportRow events={[ev(), ev({ slug: "b" })]} loading={false} />);
    expect(container.textContent).toBe("");
  });

  it("HomeSportRow tabs filter inline and deep-link Ver todos", () => {
    wrap(
      <HomeSportRow
        events={[ev(), ev({ slug: "t1", title: "Tri 1", sport_slug: "triathlon", sport_name: "Triatlón" }), ev({ slug: "r2", title: "Run 2" })]}
        loading={false}
      />,
    );
    // Most events first → Running selected by default
    expect(screen.getByRole("tab", { name: /Running/ }).getAttribute("aria-selected")).toBe("true");
    expect(screen.queryByText("Tri 1")).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: /Triatlón/ }));
    expect(screen.getByText("Tri 1")).toBeTruthy();
    expect(screen.queryByText("Run 2")).toBeNull();
    expect(screen.getByRole("link", { name: /Ver todos/ }).getAttribute("href")).toBe("/events?sport=triathlon");
  });
});

describe("SearchPill", () => {
  it("opens the full-screen search on click", () => {
    const { store } = wrap(<SearchPill />);
    fireEvent.click(screen.getByRole("button"));
    expect(store.getState().globalSearch.open).toBe(true);
  });

  it("types hints, holds, erases and cycles", () => {
    vi.useFakeTimers();
    wrap(<SearchPill typingHints={["Ab", "Cd"]} />);
    const btn = screen.getByRole("button");
    act(() => void vi.advanceTimersByTime(70));
    expect(btn.textContent).toContain("A");
    act(() => void vi.advanceTimersByTime(70));
    expect(btn.textContent).toContain("Ab");
    tick(1600); // hold
    tick(35, 3); // erase "Ab" + advance to next hint
    expect(btn.textContent).not.toContain("Ab");
    tick(70, 2);
    expect(btn.textContent).toContain("Cd");
    // accessible name stays the real placeholder
    expect(btn.textContent).toContain("Busca eventos, ciudades u organizadores");
  });

  it("is static under reduced motion and when a label is shown", () => {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }),
    });
    vi.useFakeTimers();
    const { unmount } = wrap(<SearchPill typingHints={["Maratón"]} />);
    act(() => void vi.advanceTimersByTime(5000));
    expect(screen.getByRole("button").textContent).not.toContain("Maratón");
    unmount();
    wrap(<SearchPill label="tabasco" typingHints={["Maratón"]} />);
    act(() => void vi.advanceTimersByTime(5000));
    expect(screen.getByRole("button").textContent).toContain("tabasco");
    expect(screen.getByRole("button").textContent).not.toContain("Maratón");
  });

  it("tolerates an empty hint list", () => {
    vi.useFakeTimers();
    wrap(<SearchPill typingHints={[]} />);
    act(() => void vi.advanceTimersByTime(3000));
    expect(screen.getByRole("button").textContent).toContain("Busca eventos");
  });
});
