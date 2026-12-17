// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { isInAppBrowser } from "@/utils/inAppBrowser";
import { isClerkEmailUnverifiedError, isRecoverableClerkResumeError } from "@/utils/clerkAthleteSync";

describe("isInAppBrowser", () => {
  it("flags social webviews", () => {
    expect(isInAppBrowser("Mozilla/5.0 (iPhone) Instagram 300.0")).toBe(true);
    expect(isInAppBrowser("Mozilla/5.0 (iPhone) [FBAN/FBIOS;FBAV/400]")).toBe(true);
    expect(isInAppBrowser("Mozilla/5.0 (Linux; Android 14; wv) WhatsApp")).toBe(true);
  });
  it("leaves real browsers alone", () => {
    expect(isInAppBrowser("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Version/17.0 Mobile Safari/604.1")).toBe(false);
    expect(isInAppBrowser("Mozilla/5.0 (Linux; Android 14) Chrome/120 Mobile Safari/537.36")).toBe(false);
  });
});

describe("unverified Clerk email", () => {
  it("is recognised in both locales and clears the Clerk session", () => {
    const es = "No pudimos obtener un correo verificado de esa cuenta. Entra con el código por correo.";
    const en = "We couldn't get a verified email from that account. Sign in with your email code instead.";
    expect(isClerkEmailUnverifiedError(es)).toBe(true);
    expect(isRecoverableClerkResumeError(en)).toBe(true);
  });
});

describe("distinctDistanceCount", () => {
  it("counts price stages of one distance once, even without price_group", async () => {
    const { distinctDistanceCount } = await import("@shared/priceTiers");
    expect(
      distinctDistanceCount([
        { name: "6K · Preventa", price_group: null },
        { name: "6K · Regular", price_group: null },
      ]),
    ).toBe(1);
    expect(
      distinctDistanceCount([
        { name: "6K · Preventa", price_group: "6K" },
        { name: "21K · Preventa", price_group: "21K" },
        { name: "21k · Regular", price_group: null },
      ]),
    ).toBe(2);
    expect(distinctDistanceCount([{ name: "Única", price_group: null }])).toBe(1);
  });
});
