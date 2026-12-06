/**
 * @vitest-environment jsdom
 */
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { configureStore } from "@reduxjs/toolkit";
import { Provider } from "react-redux";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import api from "@/lib/api";
import i18n from "@/i18n";
import GlobalSearchOverlay from "@/components/search/GlobalSearchOverlay";
import globalSearchReducer, { openGlobalSearch } from "@/store/slices/globalSearchSlice";
import marketplaceReducer, { setFilters } from "@/store/slices/marketplaceSlice";

let currentUrl = "";
function Where() {
  const loc = useLocation();
  currentUrl = loc.pathname + loc.search;
  return null;
}

function mount(path = "/") {
  const store = configureStore({ reducer: { globalSearch: globalSearchReducer, marketplace: marketplaceReducer } });
  render(
    <Provider store={store}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="*" element={<><GlobalSearchOverlay /><Where /><input aria-label="other" /></>} />
        </Routes>
      </MemoryRouter>
    </Provider>,
  );
  return store;
}

beforeEach(async () => {
  await i18n.changeLanguage("es");
  localStorage.clear();
  vi.spyOn(api, "get").mockImplementation(async (url: string) => {
    if (url === "/events") return { data: { events: [], total: 0 } };
    if (url === "/sport-types") return { data: { sportTypes: [] } };
    if (url === "/events/filters/cities") return { data: { cities: [] } };
    return { data: { query: "", events: [], cities: [], sports: [], organizers: [] } };
  });
});
afterEach(() => vi.restoreAllMocks());

describe("GlobalSearchOverlay", () => {
  it("opens with ⌘K and '/' but not while typing in another field", async () => {
    const store = mount();
    fireEvent.keyDown(screen.getByLabelText("other"), { key: "/" });
    expect(store.getState().globalSearch.open).toBe(false);
    fireEvent.keyDown(window, { key: "/" });
    expect(store.getState().globalSearch.open).toBe(true);
    act(() => void store.dispatch({ type: "globalSearch/closeGlobalSearch" }));
    fireEvent.keyDown(window, { key: "k", metaKey: true });
    expect(store.getState().globalSearch.open).toBe(true);
  });

  it("Enter goes to /events with the query, saves it to recents and closes", async () => {
    const store = mount();
    act(() => void store.dispatch(openGlobalSearch()));
    const input = await screen.findByPlaceholderText("Busca eventos, ciudades u organizadores");
    fireEvent.change(input, { target: { value: "  trail  " } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(currentUrl).toBe("/events?q=trail"));
    expect(store.getState().globalSearch.open).toBe(false);
    expect(JSON.parse(localStorage.getItem("triboo.recentSearches") ?? "[]")).toEqual(["trail"]);
  });

  it("seeds the draft from the current /events filters", async () => {
    const store = mount("/events");
    act(() => void store.dispatch(setFilters({ q: "maraton", sport: "running" })));
    act(() => void store.dispatch(openGlobalSearch()));
    const input = (await screen.findByPlaceholderText("Busca eventos, ciudades u organizadores")) as HTMLInputElement;
    expect(input.value).toBe("maraton");
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(currentUrl).toBe("/events?q=maraton&sport=running"));
  });

  it("works when localStorage is blocked (no recents, no crash)", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("SecurityError");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("SecurityError");
    });
    const store = mount();
    act(() => void store.dispatch(openGlobalSearch()));
    const input = await screen.findByPlaceholderText("Busca eventos, ciudades u organizadores");
    fireEvent.change(input, { target: { value: "run" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(currentUrl).toBe("/events?q=run"));
  });

  it("shows the empty state when nothing matches", async () => {
    const store = mount();
    act(() => void store.dispatch(openGlobalSearch()));
    expect(await screen.findByText(/No encontramos eventos/)).toBeTruthy();
  });
});
