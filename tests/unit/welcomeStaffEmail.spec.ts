/**
 * @vitest-environment node
 */
import { describe, it, expect } from "vitest";
import {
  athletePortalLoginUrl,
  buildWelcomeAthleteEmail,
  buildWelcomeStaffEmail,
  sponsorHttpUrlOrNull,
} from "../../api/index";

describe("buildWelcomeStaffEmail", () => {
  it("links to staff login with the email prefilled when provided", () => {
    const mail = buildWelcomeStaffEmail({
      locale: "es",
      firstName: "Victoria",
      audience: "organizer",
      appUrl: "https://triboosport.com/",
      email: "vic+run@example.com",
    });
    expect(mail.html).toContain(
      "https://triboosport.com/staff/login?email=vic%2Brun%40example.com",
    );
  });

  it("builds a rich organizer welcome in EN from form locale", () => {
    const mail = buildWelcomeStaffEmail({
      locale: "en",
      firstName: "Felix",
      audience: "organizer",
      appUrl: "https://triboosport.com",
    });

    expect(mail.subject).toMatch(/Welcome to Triboo Sport/i);
    expect(mail.html).toContain("Everything in one platform");
    expect(mail.html).toContain("What you can do");
    expect(mail.html).toContain("Stripe Connect");
    expect(mail.html).toContain("Next steps");
    expect(mail.html).toContain("/staff");
    expect(mail.html).toContain("lang=\"en\"");
    expect(mail.text).toContain("Sign in with your email");
  });

  it("localizes organizer welcome in ES when signup locale is es", () => {
    const mail = buildWelcomeStaffEmail({
      locale: "es",
      firstName: "Félix",
      audience: "organizer",
      appUrl: "https://triboosport.com",
    });

    expect(mail.subject).toMatch(/Bienvenido a Triboo Sport/i);
    expect(mail.html).toContain("Todo en una plataforma");
    expect(mail.html).toContain("Qué puedes hacer");
    expect(mail.html).toContain("Próximos pasos");
    expect(mail.html).toContain("lang=\"es-MX\"");
    expect(mail.text).toContain("soporte@triboosport.com");
  });

  it("keeps admin welcome short", () => {
    const mail = buildWelcomeStaffEmail({
      locale: "en",
      firstName: "Admin",
      audience: "admin",
      appUrl: "https://triboosport.com",
    });

    expect(mail.subject).toMatch(/Staff Console/i);
    expect(mail.html).not.toContain("Everything in one platform");
    expect(mail.html).toContain("admin panel");
  });
});

describe("sponsorHttpUrlOrNull", () => {
  it("keeps http(s) URLs and drops unsafe or local ones", () => {
    expect(sponsorHttpUrlOrNull("https://cdn.example.com/logo.png")).toBe(
      "https://cdn.example.com/logo.png",
    );
    expect(sponsorHttpUrlOrNull("javascript:alert(1)")).toBeNull();
    expect(sponsorHttpUrlOrNull("blob:http://localhost:8080/abc")).toBeNull();
    expect(sponsorHttpUrlOrNull("data:image/png;base64,AAA")).toBeNull();
    expect(sponsorHttpUrlOrNull("not a url")).toBeNull();
    expect(sponsorHttpUrlOrNull(null)).toBeNull();
  });
});

describe("athlete welcome portal link", () => {
  it("opens login with the email prefilled for code sign-in accounts", () => {
    expect(athletePortalLoginUrl("https://triboosport.com/", "Ana@Mail.com")).toBe(
      "https://triboosport.com/login?email=ana%40mail.com",
    );
  });
  it("sends Google/Facebook-only accounts to the social step", () => {
    expect(athletePortalLoginUrl("https://triboosport.com", "a@b.co", "social")).toBe(
      "https://triboosport.com/login?email=a%40b.co&method=social",
    );
  });
  it("falls back to /portal without an email", () => {
    expect(athletePortalLoginUrl("https://triboosport.com", null)).toBe(
      "https://triboosport.com/portal",
    );
  });
  it("uses the link in the welcome email CTA", () => {
    const mail = buildWelcomeAthleteEmail({
      locale: "es",
      firstName: "Brenda",
      appUrl: "https://triboosport.com",
      email: "brenda@example.com",
      signInMethod: "social",
    });
    expect(mail.html).toContain("/login?email=brenda%40example.com&amp;method=social");
    expect(mail.text).toContain("/login?email=brenda%40example.com&method=social");
  });
});
