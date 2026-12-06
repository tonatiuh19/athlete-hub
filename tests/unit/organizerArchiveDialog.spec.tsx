/**
 * @vitest-environment jsdom
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { configureStore } from "@reduxjs/toolkit";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import api from "@/lib/api";
import i18n from "@/i18n";
import OrganizerArchiveDialog from "@/components/staff/OrganizerArchiveDialog";
import OrganizerSuspendConfirmDialog from "@/components/staff/OrganizerSuspendConfirmDialog";
import staffPortalReducer from "@/store/slices/staffPortalSlice";

const impact = (over: Record<string, unknown> = {}) => ({
  organizer: { id: 9, name: "Club Ñandú" },
  impact: {
    eventsWithRegistrations: [],
    upcomingPublishedEvents: 2,
    draftEvents: 1,
    pastEvents: 4,
    activeMembers: 3,
    totalConfirmedRegistrations: 57,
    blocked: false,
    blockers: [],
    ...over,
  },
});

function mount(onArchived = vi.fn(), onOpenChange = vi.fn()) {
  const store = configureStore({ reducer: { staffPortal: staffPortalReducer } });
  render(
    <Provider store={store}>
      <MemoryRouter>
        <OrganizerArchiveDialog organizerId={9} organizerName="Club Ñandú" open onOpenChange={onOpenChange} onArchived={onArchived} />
      </MemoryRouter>
    </Provider>,
  );
  return { store, onArchived, onOpenChange };
}

beforeEach(async () => {
  await i18n.changeLanguage("es");
});
afterEach(() => vi.restoreAllMocks());

describe("OrganizerArchiveDialog", () => {
  it("lists consequences and only unlocks after typing the exact name", async () => {
    vi.spyOn(api, "get").mockResolvedValue({ data: impact() });
    const post = vi.spyOn(api, "post").mockResolvedValue({ data: { ok: true } });
    const { onArchived, onOpenChange } = mount();
    expect(await screen.findByText(/3 miembros del equipo/)).toBeTruthy();
    expect(screen.getByText(/2 eventos publicados/)).toBeTruthy();
    expect(screen.getByText(/1 borrador/)).toBeTruthy();
    expect(screen.getByText(/57 inscripciones confirmadas/)).toBeTruthy();
    const button = screen.getByRole("button", { name: "Archivar organización" });
    expect((button as HTMLButtonElement).disabled).toBe(true);

    const input = screen.getByLabelText(/escribe el nombre/i);
    fireEvent.change(input, { target: { value: "club ñand" } });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(input, { target: { value: "club ñandu" } });
    expect((button as HTMLButtonElement).disabled).toBe(false);

    fireEvent.click(button);
    await waitFor(() => expect(post).toHaveBeenCalledWith("/admin/organizers/9/archive", { confirm_name: "club ñandu" }));
    await waitFor(() => expect(onArchived).toHaveBeenCalled());
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("blocked: shows the events with athletes and no archive button or input", async () => {
    vi.spyOn(api, "get").mockResolvedValue({
      data: impact({
        blocked: true,
        blockers: ["upcoming_registrations"],
        eventsWithRegistrations: [{ id: 5, title: "Medio maratón", start_date: "2026-12-01T12:00:00Z", confirmed: 12 }],
      }),
    });
    mount();
    expect(await screen.findByText("Aún no se puede archivar")).toBeTruthy();
    const link = screen.getByRole("link", { name: "Medio maratón" });
    expect(link.getAttribute("href")).toBe("/staff/events/5/overview");
    expect(screen.getByText(/12 inscritos/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Archivar organización" })).toBeNull();
    expect(screen.queryByLabelText(/escribe el nombre/i)).toBeNull();
  });

  it("server refusal (race: someone registered meanwhile) shows the error and refreshes impact", async () => {
    const get = vi.spyOn(api, "get").mockResolvedValue({ data: impact() });
    vi.spyOn(api, "post").mockRejectedValue({ response: { status: 409, data: { code: "archive_blocked", error: "x" } } });
    const { onArchived } = mount();
    fireEvent.change(await screen.findByLabelText(/escribe el nombre/i), { target: { value: "Club Ñandú" } });
    fireEvent.click(screen.getByRole("button", { name: "Archivar organización" }));
    expect(await screen.findByText(/tiene eventos próximos con atletas inscritos/)).toBeTruthy();
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
    expect(onArchived).not.toHaveBeenCalled();
  });

  it("load failure shows an error instead of a spinner forever", async () => {
    vi.spyOn(api, "get").mockRejectedValue(new Error("offline"));
    mount();
    expect(await screen.findByText("No pudimos cargar el impacto. Inténtalo de nuevo.")).toBeTruthy();
  });
});

describe("OrganizerSuspendConfirmDialog", () => {
  it("explains consequences and confirms / cancels", () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(
      <OrganizerSuspendConfirmDialog open organizerName="Jaguares" nextStatus="suspended" saving={false} onCancel={onCancel} onConfirm={onConfirm} />,
    );
    expect(screen.getByText("¿Suspender Jaguares?")).toBeTruthy();
    expect(screen.getByText(/pierde la sesión/)).toBeTruthy();
    expect(screen.getByText(/Se pausan las inscripciones/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Suspender" }));
    expect(onConfirm).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(onCancel).toHaveBeenCalled();
  });

  it("inactive wording and disabled while saving", () => {
    render(
      <OrganizerSuspendConfirmDialog open organizerName="J" nextStatus="inactive" saving onCancel={vi.fn()} onConfirm={vi.fn()} />,
    );
    expect(screen.getByText("¿Desactivar J?")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Desactivar" }) as HTMLButtonElement).disabled).toBe(true);
  });
});
