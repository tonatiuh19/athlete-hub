/**
 * @vitest-environment jsdom
 */
import { act, render, waitFor } from "@testing-library/react";
import { configureStore } from "@reduxjs/toolkit";
import { Provider } from "react-redux";
import { MemoryRouter, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const toastError = vi.fn();
vi.mock("sonner", () => ({ toast: { error: (...a: unknown[]) => toastError(...a) } }));

import api from "@/lib/api";
import i18n from "@/i18n";
import ThemeProvider from "@/components/ThemeProvider";
import PreferencesSync from "@/components/PreferencesSync";
import { usePreferences, __resetPreferenceCounters } from "@/hooks/usePreferences";
import athleteAuthReducer from "@/store/slices/athleteAuthSlice";
import staffAuthReducer from "@/store/slices/staffAuthSlice";
import type { AthleteUser, StaffUser } from "@shared/api";

// ── matchMedia mock with a controllable OS dark setting ────────────────────────
let osDark = false;
const mqlListeners = new Set<() => void>();
function setOsDark(v: boolean) {
  osDark = v;
  mqlListeners.forEach((l) => l());
}
Object.defineProperty(window, "matchMedia", {
  configurable: true,
  value: () => ({
    get matches() {
      return osDark;
    },
    addEventListener: (_: string, l: () => void) => mqlListeners.add(l),
    removeEventListener: (_: string, l: () => void) => mqlListeners.delete(l),
  }),
});

type Prefs = ReturnType<typeof usePreferences>;
let prefs: Prefs;
let go: (path: string) => void;
function Probe() {
  prefs = usePreferences();
  go = useNavigate();
  return null;
}

const athlete = (over: Partial<AthleteUser> = {}): AthleteUser => ({
  id: 1,
  firstName: "Ana",
  lastName: "Ruiz",
  preferredLanguage: "es",
  preferredTheme: "dark",
  ...over,
});
const organizer = (over: Record<string, unknown> = {}) =>
  ({
    type: "organizer",
    id: 9,
    firstName: "Org",
    lastName: "One",
    email: "o@x.mx",
    role: "owner",
    preferredLanguage: "en",
    preferredTheme: "light",
    ...over,
  }) as unknown as StaffUser;

function mount(opts: { path?: string; athleteUser?: AthleteUser | null; staffUser?: StaffUser | null } = {}) {
  const base = {
    athleteAuth: athleteAuthReducer(undefined, { type: "@@init" }),
    staffAuth: staffAuthReducer(undefined, { type: "@@init" }),
  };
  const store = configureStore({
    reducer: { athleteAuth: athleteAuthReducer, staffAuth: staffAuthReducer },
    preloadedState: {
      athleteAuth: { ...base.athleteAuth, token: opts.athleteUser ? "atk" : null, user: opts.athleteUser ?? null },
      staffAuth: {
        ...base.staffAuth,
        token: opts.staffUser ? "stk" : null,
        role: opts.staffUser ? "organizer" : null,
        user: opts.staffUser ?? null,
      },
    },
  });
  const utils = render(
    <Provider store={store}>
      <ThemeProvider>
        <MemoryRouter initialEntries={[opts.path ?? "/"]}>
          <PreferencesSync />
          <Probe />
        </MemoryRouter>
      </ThemeProvider>
    </Provider>,
  );
  return { store, ...utils };
}

const html = () => document.documentElement;
const isDark = () => html().classList.contains("dark");

beforeEach(async () => {
  localStorage.clear();
  localStorage.setItem("triboo.pref.migrated", "1");
  html().classList.remove("dark");
  osDark = false;
  toastError.mockReset();
  __resetPreferenceCounters();
  await i18n.changeLanguage("es");
  vi.spyOn(navigator, "languages", "get").mockReturnValue(["es-MX"]);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("guest", () => {
  it("defaults to system theme and browser language; nothing saved remotely", async () => {
    const patch = vi.spyOn(api, "patch");
    mount();
    expect(prefs.realm).toBe("guest");
    expect(prefs.theme).toBe("system");
    expect(isDark()).toBe(false);
    await act(async () => {
      expect(await prefs.setThemePref("dark")).toBe(true);
    });
    expect(isDark()).toBe(true);
    expect(html().style.colorScheme).toBe("dark");
    expect(localStorage.getItem("triboo.pref.guest.theme")).toBe("dark");
    await act(async () => {
      await prefs.setLocalePref("en");
    });
    expect(i18n.language).toBe("en");
    expect(html().lang).toBe("en");
    expect(localStorage.getItem("triboo.pref.guest.lang")).toBe("en");
    expect(patch).not.toHaveBeenCalled();
  });

  it("follows the OS live while on 'system'", async () => {
    mount();
    expect(isDark()).toBe(false);
    act(() => setOsDark(true));
    expect(isDark()).toBe(true);
    expect(prefs.resolvedTheme).toBe("dark");
    await act(async () => {
      await prefs.setThemePref("light");
    });
    act(() => setOsDark(false));
    act(() => setOsDark(true));
    expect(isDark()).toBe(false); // explicit choice ignores the OS
  });

  it("defaults the public site to Spanish when nothing is stored (indexed language)", async () => {
    // The browser says English, but guests get es-MX — the language crawlers index (shared/seo.ts).
    vi.spyOn(navigator, "languages", "get").mockReturnValue(["fr-FR", "en-US"]);
    mount();
    await waitFor(() => expect(i18n.language).toBe("es"));
  });

  it("an explicit ?lang=en link wins over the default", async () => {
    window.history.replaceState(null, "", "/events?lang=en");
    try {
      mount();
      await waitFor(() => expect(i18n.language).toBe("en"));
    } finally {
      window.history.replaceState(null, "", "/");
    }
  });

  it("ignores invalid values and no-op changes", async () => {
    mount();
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    await act(async () => {
      expect(await prefs.setThemePref("neon" as never)).toBe(true);
      expect(await prefs.setThemePref("system")).toBe(true);
      expect(await prefs.setLocalePref("fr" as never)).toBe(true);
    });
    expect(setItem).not.toHaveBeenCalled();
    expect(prefs.theme).toBe("system");
  });

  it("still works when storage is blocked (private mode / quota)", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });
    mount();
    await act(async () => {
      expect(await prefs.setThemePref("dark")).toBe(true);
    });
    expect(isDark()).toBe(true);
  });
});

describe("athlete account", () => {
  it("account value beats a stale device cache and is cached for the next first paint", async () => {
    localStorage.setItem("triboo.pref.athlete.theme", "light");
    mount({ athleteUser: athlete({ preferredTheme: "dark", preferredLanguage: "en" }) });
    await waitFor(() => expect(isDark()).toBe(true));
    expect(localStorage.getItem("triboo.pref.athlete.theme")).toBe("dark");
    await waitFor(() => expect(i18n.language).toBe("en"));
    expect(localStorage.getItem("triboo.pref.athlete.lang")).toBe("en");
  });

  it("saves to the account (optimistic) on success", async () => {
    const patch = vi.spyOn(api, "patch").mockResolvedValue({ data: { preferred_theme: "light" } });
    const { store } = mount({ athleteUser: athlete() });
    await act(async () => {
      expect(await prefs.setThemePref("light")).toBe(true);
    });
    expect(patch).toHaveBeenCalledWith("/athlete/preferences", { preferred_theme: "light" }, expect.anything());
    expect(store.getState().athleteAuth.user?.preferredTheme).toBe("light");
    expect(isDark()).toBe(false);
    expect(localStorage.getItem("triboo.pref.athlete.theme")).toBe("light");
    expect(localStorage.getItem("triboo.pref.guest.theme")).toBeNull(); // guest untouched
  });

  it("rolls back theme everywhere and toasts when the save fails", async () => {
    vi.spyOn(api, "patch").mockRejectedValue({ response: { data: { error: "boom" } } });
    const { store } = mount({ athleteUser: athlete({ preferredTheme: "dark" }) });
    await waitFor(() => expect(isDark()).toBe(true));
    await act(async () => {
      expect(await prefs.setThemePref("light")).toBe(false);
    });
    expect(isDark()).toBe(true);
    expect(store.getState().athleteAuth.user?.preferredTheme).toBe("dark");
    expect(localStorage.getItem("triboo.pref.athlete.theme")).toBe("dark");
    expect(toastError).toHaveBeenCalledTimes(1);
  });

  it("rolls back language when the save fails", async () => {
    vi.spyOn(api, "patch").mockRejectedValue(new Error("offline"));
    const { store } = mount({ athleteUser: athlete({ preferredLanguage: "es" }) });
    await act(async () => {
      expect(await prefs.setLocalePref("en")).toBe(false);
    });
    expect(i18n.language).toBe("es");
    expect(store.getState().athleteAuth.user?.preferredLanguage).toBe("es");
    expect(localStorage.getItem("triboo.pref.athlete.lang")).toBe("es");
    expect(toastError).toHaveBeenCalledTimes(1);
  });

  it("a stale failure never reverts a newer choice (rapid clicks)", async () => {
    let rejectFirst!: (e: unknown) => void;
    vi.spyOn(api, "patch")
      .mockImplementationOnce(() => new Promise((_, rej) => (rejectFirst = rej)))
      .mockResolvedValueOnce({ data: { preferred_theme: "system" } });
    mount({ athleteUser: athlete({ preferredTheme: "dark" }) });
    let first!: Promise<boolean>;
    await act(async () => {
      first = prefs.setThemePref("light");
    });
    await act(async () => {
      await prefs.setThemePref("system");
    });
    await act(async () => {
      rejectFirst(new Error("late failure"));
      await first;
    });
    expect(prefs.theme).toBe("system");
    expect(localStorage.getItem("triboo.pref.athlete.theme")).toBe("system");
    expect(toastError).not.toHaveBeenCalled();
  });
});

describe("staff vs athlete (separate preferences)", () => {
  it("each realm paints its own preference and switching routes swaps them", async () => {
    vi.spyOn(api, "patch").mockResolvedValue({ data: {} });
    mount({
      path: "/staff/events",
      athleteUser: athlete({ preferredTheme: "dark", preferredLanguage: "es" }),
      staffUser: organizer({ preferredTheme: "light", preferredLanguage: "en" }),
    });
    await waitFor(() => expect(prefs.realm).toBe("staff"));
    await waitFor(() => expect(isDark()).toBe(false));
    await waitFor(() => expect(i18n.language).toBe("en"));

    act(() => go("/portal"));
    await waitFor(() => expect(prefs.realm).toBe("athlete"));
    await waitFor(() => expect(isDark()).toBe(true));
    await waitFor(() => expect(i18n.language).toBe("es"));
  });

  it("staff changes go to the staff account endpoint and never touch athlete keys", async () => {
    const patch = vi.spyOn(api, "patch").mockResolvedValue({ data: {} });
    mount({ path: "/staff", athleteUser: athlete(), staffUser: organizer() });
    await waitFor(() => expect(prefs.realm).toBe("staff"));
    await act(async () => {
      await prefs.setThemePref("dark");
      await prefs.setLocalePref("es");
    });
    expect(patch).toHaveBeenCalledWith("/auth/organizer/me", { preferred_theme: "dark" }, expect.anything());
    expect(patch).toHaveBeenCalledWith("/auth/organizer/me", { preferred_language: "es" }, expect.anything());
    expect(localStorage.getItem("triboo.pref.staff.theme")).toBe("dark");
    expect(localStorage.getItem("triboo.pref.athlete.theme")).toBeNull();
    expect(localStorage.getItem("triboo.pref.athlete.lang")).toBeNull();
  });
});

describe("cross-tab sync", () => {
  function storageEvent(key: string, newValue: string | null) {
    if (newValue == null) localStorage.removeItem(key);
    else localStorage.setItem(key, newValue);
    window.dispatchEvent(new StorageEvent("storage", { key, newValue }));
  }

  it("applies another tab's change to the same account instantly", async () => {
    const { store } = mount({ athleteUser: athlete({ preferredTheme: "dark", preferredLanguage: "es" }) });
    await waitFor(() => expect(isDark()).toBe(true));
    act(() => storageEvent("triboo.pref.athlete.theme", "light"));
    await waitFor(() => expect(isDark()).toBe(false));
    expect(store.getState().athleteAuth.user?.preferredTheme).toBe("light");
    act(() => storageEvent("triboo.pref.athlete.lang", "en"));
    await waitFor(() => expect(i18n.language).toBe("en"));
  });

  it("ignores other realms, unrelated keys and garbage values", async () => {
    const { store } = mount({ athleteUser: athlete({ preferredTheme: "dark" }) });
    await waitFor(() => expect(isDark()).toBe(true));
    act(() => storageEvent("triboo.pref.staff.theme", "light"));
    act(() => storageEvent("some-other-key", "light"));
    act(() => storageEvent("triboo.pref.athlete.theme", "neon"));
    await new Promise((r) => setTimeout(r, 20));
    expect(isDark()).toBe(true);
    expect(store.getState().athleteAuth.user?.preferredTheme).toBe("dark");
  });

  it("guest tabs follow a guest change in another tab", async () => {
    mount();
    act(() => storageEvent("triboo.pref.guest.theme", "dark"));
    await waitFor(() => expect(isDark()).toBe(true));
    act(() => storageEvent("triboo.pref.guest.theme", null)); // cleared → back to system
    await waitFor(() => expect(isDark()).toBe(false));
  });
});
