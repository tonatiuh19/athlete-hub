/**
 * @vitest-environment node
 */
import { describe, it, expect } from "vitest";
import { PDFDocument } from "pdf-lib";
import {
  buildRegistrationTicketPdf,
  computeTicketPriceBreakdown,
  formatTicketEventDate,
  formatTicketLocation,
  generateTicketQrPng,
} from "../../server/registrationTicket";

const TOKEN = "a".repeat(32) + "0123456789abcdef0123456789abcdef";

describe("registration ticket helpers", () => {
  it("renders the raw check-in token as a PNG QR", async () => {
    const png = await generateTicketQrPng(TOKEN);
    expect(png.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    // Small enough to inline in an email
    expect(png.length).toBeLessThan(20_000);
    await expect(generateTicketQrPng("")).rejects.toThrow();
  });

  it("formats the event date in the event timezone and locale", () => {
    // 13:00 UTC = 07:00 in Mexico City (UTC-6, no DST)
    const es = formatTicketEventDate(new Date("2027-03-14T13:00:00Z"), "America/Mexico_City", "es");
    const en = formatTicketEventDate("2027-03-14 13:00:00", "America/Mexico_City", "en");
    expect(es).toMatch(/14 de marzo de 2027/);
    expect(es).toMatch(/7:00/);
    expect(en).toMatch(/March 14, 2027/);
    expect(en).toMatch(/7:00/);
    expect(formatTicketEventDate(null, "America/Mexico_City", "es")).toBeNull();
  });

  it("dedupes location parts", () => {
    expect(
      formatTicketLocation({ name: "Parque Fundidora", address: null, city: "Monterrey", state: "monterrey" }),
    ).toBe("Parque Fundidora, Monterrey");
    expect(formatTicketLocation({})).toBeNull();
  });

  it("derives the discount from line items vs total", () => {
    expect(
      computeTicketPriceBreakdown({ priceCents: 50_000, serviceFeeCents: 4_000, extrasCents: 10_000, totalCents: 54_000 }),
    ).toMatchObject({ discountCents: 10_000, totalCents: 54_000, currency: "MXN" });
    expect(
      computeTicketPriceBreakdown({ priceCents: 50_000, serviceFeeCents: 4_000, extrasCents: 0, totalCents: 54_000 })
        .discountCents,
    ).toBe(0);
  });

  it("builds a one-page PDF pass with the QR image, tolerating non-WinAnsi text", async () => {
    const png = await generateTicketQrPng(TOKEN);
    const bytes = await buildRegistrationTicketPdf(
      {
        locale: "es",
        athleteFullName: "Ñandú Pérez 🏃",
        eventTitle: "Medio Maratón “Raíces” 2027",
        categoryName: "21K Libre",
        registrationNumber: "RAI-00042",
        bibNumber: "1042",
        eventDateLabel: "domingo, 14 de marzo de 2027, 7:00 a.m. CST",
        locationLabel: "Parque Fundidora, Monterrey",
        organizerName: "Club Raíces",
        price: computeTicketPriceBreakdown({ priceCents: 50_000, serviceFeeCents: 4_000, extrasCents: 0, totalCents: 49_000 }),
        fieldAnswers: [{ label: "Talla", value: "M" }],
        appHost: "triboosport.com",
      },
      png,
    );
    expect(Buffer.from(bytes).subarray(0, 5).toString()).toBe("%PDF-");
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(1);
    expect(doc.getTitle()).toContain("RAI-00042");
    expect(bytes.length).toBeLessThan(200_000);
  });
});
