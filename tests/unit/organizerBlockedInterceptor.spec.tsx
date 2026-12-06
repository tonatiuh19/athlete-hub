/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AxiosAdapter } from "axios";
import api from "@/lib/api";

function respond(status: number, data: unknown): AxiosAdapter {
  return async (config) =>
    Promise.reject(Object.assign(new Error(`HTTP ${status}`), { config, response: { status, data, config } }));
}

const original = api.defaults.adapter;
afterEach(() => {
  api.defaults.adapter = original;
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("API client: organization locked mid-session", () => {
  it.each(["organizer_suspended", "organizer_archived"])("%s clears the staff session", async (code) => {
    localStorage.setItem("athlete_hub_staff_token", "tok");
    localStorage.setItem("athlete_hub_staff_role", "organizer");
    api.defaults.adapter = respond(403, { code, error: "locked" });
    await expect(api.get("/organizer/events")).rejects.toBeTruthy();
    expect(localStorage.getItem("athlete_hub_staff_token")).toBeNull();
  });

  it("other 403s (e.g. permission) keep the session", async () => {
    localStorage.setItem("athlete_hub_staff_token", "tok");
    api.defaults.adapter = respond(403, { code: "forbidden", error: "nope" });
    await expect(api.get("/organizer/events")).rejects.toBeTruthy();
    expect(localStorage.getItem("athlete_hub_staff_token")).toBe("tok");
  });
});
