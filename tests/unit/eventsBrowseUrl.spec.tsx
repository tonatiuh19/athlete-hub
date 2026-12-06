/**
 * @vitest-environment jsdom
 */
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { configureStore } from "@reduxjs/toolkit";
import { Provider } from "react-redux";
import { HelmetProvider } from "react-helmet-async";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import api from "@/lib/api";
import i18n from "@/i18n";
import EventsBrowse from "@/pages/events/EventsBrowse";
import marketplaceReducer from "@/store/slices/marketplaceSlice";
import globalSearchReducer from "@/store/slices/globalSearchSlice";

class IO {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
}
(globalThis as unknown as { IntersectionObserver: unknown }).IntersectionObserver = IO;

let url = "";
function Where() {
  const l = useLocation();
  url = l.pathname + l.search;
  return null;
}

const eventsCalls: Record<string, unknown>[] = [];

function mount(path: string) {
  const store = configureStore({ reducer: { marketplace: marketplaceReducer, globalSearch: globalSearchReducer } });
  render(
    <HelmetProvider>
      <Provider store={store}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/events" element={<><EventsBrowse /><Where /></>} />
          </Routes>
        </MemoryRouter>
      </Provider>
    </HelmetProvider>,
  );
  return store;
}

beforeEach(async () => {
  await i18n.changeLanguage("es");
  eventsCalls.length = 0;
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  });
  vi.spyOn(api, "get").mockImplementation(async (u: string, cfg?: { params?: Record<string, unknown> }) => {
    if (u === "/events") {
      eventsCalls.push(cfg?.params ?? {});
      return { data: { events: [], total: 0 } };
    }
    if (u === "/sport-types") return { data: { sportTypes: [{ id: 1, slug: "running", name: "Running" }] } };
    if (u === "/events/filters/cities") return { data: { cities: [] } };
    return { data: {} };
  });
});
afterEach(() => vi.restoreAllMocks());

describe("EventsBrowse URL ↔ store", () => {
  it("hydrates filters, price (pesos → cents) and view from the URL", async () => {
    const store = mount("/events?sport=running&organizer=org-x&maxPrice=500&view=calendar");
    await waitFor(() => expect(store.getState().marketplace.viewMode).toBe("calendar"));
    expect(store.getState().marketplace.filters).toMatchObject({ sport: "running", organizer: "org-x", maxPrice: "500" });
    await waitFor(() => expect(eventsCalls[eventsCalls.length - 1]).toMatchObject({ sport: "running", organizer: "org-x", maxPrice: 50000 }));
  });

  it("unknown view values fall back to grid", async () => {
    const store = mount("/events?view=split");
    await waitFor(() => expect(store.getState().marketplace.viewMode).toBe("grid"));
  });

  it("switching view keeps filters in the URL; grid drops the view param", async () => {
    mount("/events?sport=running");
    fireEvent.click(await screen.findByRole("tab", { name: "Calendario" }));
    await waitFor(() => expect(url).toBe("/events?sport=running&view=calendar"));
    fireEvent.click(screen.getByRole("tab", { name: "Cuadrícula" }));
    await waitFor(() => expect(url).toBe("/events?sport=running"));
  });

  it("removing a chip and resetting keep the current view", async () => {
    mount("/events?q=trail&sport=running&view=calendar");
    fireEvent.click(await screen.findByRole("button", { name: /Quitar filtro.*trail/ }));
    await waitFor(() => expect(url).toBe("/events?sport=running&view=calendar"));
    // empty state → reset button
    fireEvent.click(await screen.findByRole("button", { name: "Restablecer filtros" }));
    await waitFor(() => expect(url).toBe("/events?view=calendar"));
  });

  it("shows the active-filter count on the Filtros button", async () => {
    mount("/events?sport=running&dateFrom=2026-11-01&dateTo=2026-11-30&minPrice=500&maxPrice=1000");
    const btn = await screen.findByRole("button", { name: "Filtros" });
    await waitFor(() => expect(btn.textContent).toContain("3"));
  });
});
