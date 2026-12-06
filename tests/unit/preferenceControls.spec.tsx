/**
 * @vitest-environment jsdom
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { configureStore } from "@reduxjs/toolkit";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

import i18n from "@/i18n";
import ThemeProvider from "@/components/ThemeProvider";
import PreferenceControls from "@/components/PreferenceControls";
import athleteAuthReducer from "@/store/slices/athleteAuthSlice";
import staffAuthReducer from "@/store/slices/staffAuthSlice";

Object.defineProperty(window, "matchMedia", {
  configurable: true,
  value: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
});

function mount(variant: "footer" | "card") {
  const store = configureStore({ reducer: { athleteAuth: athleteAuthReducer, staffAuth: staffAuthReducer } });
  return render(
    <Provider store={store}>
      <ThemeProvider>
        <MemoryRouter>
          <PreferenceControls variant={variant} />
        </MemoryRouter>
      </ThemeProvider>
    </Provider>,
  );
}

beforeEach(async () => {
  localStorage.clear();
  localStorage.setItem("triboo.pref.migrated", "1");
  document.documentElement.classList.remove("dark");
  await i18n.changeLanguage("es");
});

describe("PreferenceControls", () => {
  it("card: labeled radiogroups reflect and change the current values", async () => {
    mount("card");
    expect(screen.getByText("Idioma y apariencia")).toBeTruthy();
    expect(screen.getByText("Se guarda en este dispositivo.")).toBeTruthy();
    const lang = screen.getByRole("radiogroup", { name: "Idioma" });
    const theme = screen.getByRole("radiogroup", { name: "Tema" });
    expect(screen.getByRole("radio", { name: "Español" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("radio", { name: /Sistema/ }).getAttribute("aria-checked")).toBe("true");
    expect(lang).toBeTruthy();
    expect(theme).toBeTruthy();
    expect(screen.getByText(/Sigue la configuración/)).toBeTruthy();

    fireEvent.click(screen.getByRole("radio", { name: /Oscuro/ }));
    await waitFor(() => expect(document.documentElement.classList.contains("dark")).toBe(true));
    expect(screen.queryByText(/Sigue la configuración/)).toBeNull();

    fireEvent.click(screen.getByRole("radio", { name: "English" }));
    await waitFor(() => expect(i18n.language).toBe("en"));
    expect(screen.getByRole("radiogroup", { name: "Language" })).toBeTruthy();
  });

  it("footer: compact controls keep accessible names", async () => {
    mount("footer");
    expect(screen.getByRole("radiogroup", { name: "Idioma" })).toBeTruthy();
    expect(screen.getByRole("radio", { name: "EN" })).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "Claro" }));
    await waitFor(() => expect(localStorage.getItem("triboo.pref.guest.theme")).toBe("light"));
  });

  it("keyboard: arrow keys move the selection", async () => {
    mount("card");
    const es = screen.getByRole("radio", { name: "Español" });
    es.focus();
    fireEvent.keyDown(es, { key: "ArrowRight" });
    await waitFor(() => expect(i18n.language).toBe("en"));
  });
});
