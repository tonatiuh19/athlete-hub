/**
 * @vitest-environment jsdom
 */
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import EventConsoleHeaderFrame from "@/components/staff/event-console/EventConsoleHeaderFrame";
import EventConsoleSectionHeader from "@/components/staff/event-console/EventConsoleSectionHeader";
import { EventConsoleChromeProvider } from "@/components/staff/event-console/EventConsoleChromeContext";
import { EventConsoleProvider } from "@/components/staff/event-console/EventConsoleContext";

describe("EventConsoleSectionHeader", () => {
  it("renders inline outside the console chrome host", () => {
    render(
      <EventConsoleSectionHeader
        title="Resumen"
        badge={<span>Draft</span>}
        subdomain="endgame"
        subdomainLive={false}
        actions={<button type="button">Publish</button>}
      />,
    );

    expect(screen.getByRole("heading", { name: "Resumen" })).toBeTruthy();
    expect(screen.getByText("Draft")).toBeTruthy();
    // Subdomain chip is hidden for now.
    expect(screen.queryByText("endgame.triboosport.com")).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByRole("button", { name: "Publish" })).toBeTruthy();
  });

  it("portals into the chrome host when provided", () => {
    const host = document.createElement("div");
    document.body.appendChild(host);

    render(
      <EventConsoleChromeProvider
        hostEl={host}
        mobileMenu={{ open: false, onToggle: () => undefined }}
      >
        <EventConsoleSectionHeader title="Categorías" subdomain="endgame" />
      </EventConsoleChromeProvider>,
    );

    expect(host.querySelector("h1")?.textContent).toBe("Categorías");
    document.body.removeChild(host);
  });
});

describe("EventConsoleHeaderFrame", () => {
  it("does not show the subdomain chip (hidden for now)", () => {
    render(
      <EventConsoleHeaderFrame
        title="Detalles"
        subdomain="endgame"
        subdomainLive
      />,
    );

    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.queryByText(/triboosport\.com/)).toBeNull();
  });

  it("shows the event breadcrumb inside the console and hides the status on desktop", () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    render(
      <EventConsoleProvider eventId={9} eventTitle="Raíces del Sol 2027">
        <EventConsoleChromeProvider hostEl={host} mobileMenu={{ open: false, onToggle: () => undefined }}>
          <EventConsoleSectionHeader title="Cobros y pagos" badge={<span>Publicado</span>} />
        </EventConsoleChromeProvider>
      </EventConsoleProvider>,
    );
    expect(screen.getByTestId("console-breadcrumb").textContent).toContain("Raíces del Sol 2027");
    expect(screen.getByText("Publicado").parentElement?.className).toContain("lg:hidden");
  });
});
