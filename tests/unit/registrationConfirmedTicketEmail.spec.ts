/**
 * @vitest-environment node
 */
import { describe, it, expect } from "vitest";
import { buildRegistrationConfirmedEmail, buildRegistrationTicketAssets } from "../../api/index";
import { TICKET_QR_CONTENT_ID } from "../../server/registrationTicket";

const TOKEN = "f".repeat(64);

const reg = {
  registration_number: "MOCK-00042",
  bib_number: "1042",
  qr_code_token: TOKEN,
  price_cents: 50_000,
  service_fee_cents: 4_000,
  total_cents: 49_000,
  currency: "MXN",
  event_title: "Mock Marathon 2027",
  category_name: "21K Elite",
  event_start_date: new Date("2027-03-14T13:00:00Z"),
  event_timezone: "America/Mexico_City",
  location_name: "Parque Fundidora",
  location_city: "Monterrey",
  organizer_name: "Club Mock",
  is_simulation: 0,
};

async function build(locale: "es" | "en") {
  const assets = await buildRegistrationTicketAssets(reg, {
    registrationId: 42,
    locale,
    athleteFullName: "Alex Rivera",
    purchasedExtras: [],
    fieldAnswers: [{ label: "Talla de playera", value: "M" }],
    appUrl: "https://triboosport.com",
  });
  const mail = buildRegistrationConfirmedEmail({
    locale,
    firstName: "Alex",
    eventTitle: reg.event_title,
    categoryName: reg.category_name,
    registrationNumber: reg.registration_number,
    appUrl: "https://triboosport.com",
    ticket: assets.ticket,
  });
  return { assets, mail };
}

describe("registration confirmation ticket email", () => {
  it("attaches an inline QR (cid) and a printable PDF pass", async () => {
    const { assets } = await build("es");
    expect(assets.attachments.map((a) => [a.contentType, a.contentId ?? null])).toEqual([
      ["image/png", TICKET_QR_CONTENT_ID],
      ["application/pdf", null],
    ]);
    expect(assets.attachments[1].filename).toBe("pase-MOCK-00042.pdf");
    const total = assets.attachments.reduce((n, a) => n + a.content.length, 0);
    expect(total).toBeLessThan(300_000);
    expect(assets.ticket.pdfAttached).toBe(true);
  });

  it("renders the pass card: full name, category, folio, bib, date, location, prices, answers", async () => {
    const { mail } = await build("es");
    for (const s of [
      "Alex Rivera",
      "21K Elite",
      "MOCK-00042",
      "1042",
      "14 de marzo de 2027",
      "Parque Fundidora, Monterrey",
      "Resumen de pago",
      "Descuento",
      "Talla de playera",
      `src="cid:${TICKET_QR_CONTENT_ID}"`,
      'alt="Código QR de check-in de tu inscripción"',
      "/portal/registrations",
    ]) {
      expect(mail.html, s).toContain(s);
    }
    // Email-client safety + never leak the check-in token
    expect(mail.html).not.toContain("data:image");
    expect(mail.html).not.toContain("<svg");
    expect(mail.html).not.toContain(TOKEN);
    expect(mail.text).not.toContain(TOKEN);
    expect(mail.html.length).toBeLessThan(102_000); // Gmail clips above ~102KB
  });

  it("rich plain-text fallback in English", async () => {
    const { mail } = await build("en");
    expect(mail.text).toContain("EVENT PASS");
    expect(mail.text).toContain("Athlete: Alex Rivera");
    expect(mail.text).toContain("Category / distance: 21K Elite");
    expect(mail.text).toContain("Bib: 1042");
    expect(mail.text).toMatch(/Date & time: .*March 14, 2027/);
    expect(mail.text).toContain("Discount: -$");
    expect(mail.text).toContain("printable PDF pass is attached");
    expect(mail.text).toContain("https://triboosport.com/portal/registrations");
  });

  it("adds a login-gated 'View my pass' link under the QR (html + text), never the QR token", async () => {
    const assets = await buildRegistrationTicketAssets(reg, {
      registrationId: 42,
      locale: "es",
      athleteFullName: "Alex Rivera",
      purchasedExtras: [],
      fieldAnswers: [],
      appUrl: "https://triboosport.com",
    });
    const mail = buildRegistrationConfirmedEmail({
      locale: "es",
      firstName: "Alex",
      eventTitle: reg.event_title,
      categoryName: reg.category_name,
      registrationNumber: reg.registration_number,
      appUrl: "https://triboosport.com/",
      ticket: assets.ticket,
      registrationId: 42,
      athleteEmail: "Alex@Example.com",
    });
    const expected =
      "https://triboosport.com/login?email=alex%40example.com&returnTo=%2Fportal%2Fregistrations%3Fqr%3D42";
    expect(mail.html).toContain(`href="${expected.replace(/&/g, "&amp;")}"`);
    expect(mail.html).toContain("Ver mi pase");
    // Button sits right below the QR image, before the athlete details
    const qrAt = mail.html.indexOf(`cid:${TICKET_QR_CONTENT_ID}`);
    const btnAt = mail.html.indexOf("Ver mi pase");
    expect(btnAt).toBeGreaterThan(qrAt);
    expect(btnAt).toBeLessThan(mail.html.indexOf("Alex Rivera"));
    expect(mail.text).toContain(`Ver mi pase: ${expected}`);
    for (const out of [mail.html, mail.text]) {
      expect(out).not.toContain(TOKEN);
      expect(out).not.toMatch(/qr_code_token|token=/i);
    }
  });

  it("pass link without email goes straight to the guarded portal page; guests get no pass link", () => {
    const base = {
      locale: "en" as const,
      firstName: "Alex",
      eventTitle: "X",
      categoryName: "5K",
      registrationNumber: "F-1",
      appUrl: "https://triboosport.com",
      ticket: { athleteFullName: "Alex Rivera", qrContentId: TICKET_QR_CONTENT_ID },
      registrationId: 7,
    };
    const mail = buildRegistrationConfirmedEmail(base);
    expect(mail.html).toContain('href="https://triboosport.com/portal/registrations?qr=7"');
    expect(mail.text).toContain("View my pass: https://triboosport.com/portal/registrations?qr=7");
    const guest = buildRegistrationConfirmedEmail({
      ...base,
      guestClaimUrl: "https://triboosport.com/login?claimToken=abc",
    });
    expect(guest.html).not.toContain("View my pass");
    expect(guest.text).not.toContain("View my pass");
  });

  it("without a ticket keeps the legacy card (backward compatible)", () => {
    const mail = buildRegistrationConfirmedEmail({
      locale: "es",
      firstName: "Alex",
      eventTitle: "X",
      categoryName: "5K",
      registrationNumber: "F-1",
      appUrl: "https://triboosport.com",
    });
    expect(mail.html).not.toContain("cid:");
    expect(mail.html).toContain("F-1");
  });
});
