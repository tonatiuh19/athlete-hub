/**
 * @vitest-environment jsdom
 */
import { describe, expect, it } from "vitest";
import { lazy, Suspense } from "react";
import { render, screen } from "@testing-library/react";
import { configureStore } from "@reduxjs/toolkit";
import { Provider } from "react-redux";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import "@/i18n";
import staffAuthReducer from "@/store/slices/staffAuthSlice";
import staffPortalReducer from "@/store/slices/staffPortalSlice";
import EventConsoleLayout from "@/components/staff/event-console/EventConsoleLayout";

// A section whose code never finishes downloading.
const NeverLoads = lazy(() => new Promise<{ default: () => null }>(() => undefined));

function makeStore() {
  const base = configureStore({ reducer: { staffAuth: staffAuthReducer, staffPortal: staffPortalReducer } }).getState();
  return configureStore({
    reducer: { staffAuth: staffAuthReducer, staffPortal: staffPortalReducer },
    preloadedState: {
      staffAuth: { ...base.staffAuth, role: "admin", token: "t", loading: false },
      staffPortal: {
        ...base.staffPortal,
        eventDetail: {
          event: { id: 7, title: "Raíces del Sol 2027", status: "published", start_date: "2099-03-14", location_city: "Tulum" },
          categories: [],
        } as never,
      },
    },
  });
}

describe("EventConsoleLayout", () => {
  it("keeps the sidebar on screen while a section's code is still loading", () => {
    render(
      <Suspense fallback={<div>app-fallback</div>}>
      <Provider store={makeStore()}>
        <MemoryRouter initialEntries={["/staff/events/7/edit"]}>
          <Routes>
            <Route path="/staff/events/:eventId" element={<EventConsoleLayout />}>
              <Route path="edit" element={<NeverLoads />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </Provider>
      </Suspense>,
    );
    const card = screen.getAllByTestId("console-identity-card")[0];
    expect(card.textContent).toContain("Raíces del Sol 2027");
    expect(card.textContent).toMatch(/Tulum/);
  });
});
