import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DEFAULT_LEGAL_ENTITY } from "../../shared/siteLegal.js";
import { applyLegalTemplate } from "../../client/utils/legalTemplate.js";

const root = resolve(import.meta.dirname, "../..");

function loadLegal(locale: "es" | "en", file: string): string {
  return readFileSync(
    resolve(root, `client/content/legal/${locale}/${file}`),
    "utf8",
  );
}

describe("legal documents — Triboo platform-only liability (MX)", () => {
  it("bumps lastUpdated on the published legal entity defaults", () => {
    expect(DEFAULT_LEGAL_ENTITY.lastUpdated).toBe("2026-12-09");
  });

  it("ES terms: Triboo does not own events; organizer bears event liability", () => {
    const rendered = applyLegalTemplate(
      loadLegal("es", "terms-of-service.md"),
      DEFAULT_LEGAL_ENTITY,
    );
    expect(rendered).toMatch(/no es dueño/i);
    expect(rendered).toMatch(/facilitación de transacciones/i);
    expect(rendered).toMatch(/exclusivamente entre el Usuario y el Organizador/i);
    expect(rendered).toMatch(/artículo 90 de la LFPC/i);
    expect(rendered).toMatch(/leyes federales de los Estados Unidos Mexicanos/i);
    expect(rendered).toMatch(/domicilio de Triboo/i);
    expect(rendered).toContain("**Ciudad de México**");
    expect(rendered).toMatch(/Mercado Pago/);
    expect(rendered).toMatch(/OXXO o SPEI no pueden reembolsarse automáticamente/i);
    expect(rendered).toMatch(/menores de edad/i);
    expect(rendered).not.toMatch(/INAI/);
  });

  it("EN terms: mirror ownership and facilitator language", () => {
    const rendered = applyLegalTemplate(
      loadLegal("en", "terms-of-service.md"),
      DEFAULT_LEGAL_ENTITY,
    );
    expect(rendered).toMatch(/does not own/i);
    expect(rendered).toMatch(/payment-transaction facilitation/i);
    expect(rendered).toMatch(/exclusively between the User and the Organizer/i);
    expect(rendered).toMatch(/LFPC Article 90/i);
  });

  it("ES privacy: hybrid roles (Triboo controller of platform data, organizer of event data), 2025 LFPDPPP", () => {
    const rendered = applyLegalTemplate(
      loadLegal("es", "privacy-notice.md"),
      DEFAULT_LEGAL_ENTITY,
    );
    expect(rendered).toMatch(/Triboo es responsable/i);
    expect(rendered).toMatch(/El Organizador del evento es responsable/i);
    expect(rendered).toMatch(/actúa como \*\*encargado\*\*/i);
    expect(rendered).toMatch(/20 de marzo de 2025/);
    expect(rendered).toMatch(/Secretaría Anticorrupción y Buen Gobierno/);
    expect(rendered).toMatch(/Stripe/i);
    expect(rendered).toMatch(/Mercado Pago/);
    expect(rendered).not.toMatch(/INAI/);
  });

  it("ES organizer terms: exclusive ownership + no solidary liability for sporting service", () => {
    const rendered = applyLegalTemplate(
      loadLegal("es", "organizer-terms.md"),
      DEFAULT_LEGAL_ENTITY,
    );
    expect(rendered).toMatch(/único propietario y responsable jurídico del evento/i);
    expect(rendered).toMatch(/no existe responsabilidad solidaria/i);
    expect(rendered).toMatch(/responsable receptor/i);
    expect(rendered).toMatch(/seguros/i);
    expect(rendered).toMatch(/3\.5% del precio de inscripción más MX\$10\.00/);
    expect(rendered).toMatch(/3 meses previos/);
    expect(rendered).toMatch(/prevalecen/);
    expect(rendered).toContain("**Ciudad de México**");
  });
});
