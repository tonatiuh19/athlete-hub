import fs from "node:fs";
import type { Page } from "@playwright/test";
import { E2E_STATE_FILE, type E2EState } from "./constants";

export function loadState(): E2EState {
  return JSON.parse(fs.readFileSync(E2E_STATE_FILE, "utf8")) as E2EState;
}

/** Sign in by injecting the session the app keeps in localStorage (see client/lib/api.ts). */
export async function signInAs(page: Page, realm: "athlete" | "admin" | "organizer", token: string) {
  await page.addInitScript(
    ([r, t]) => {
      if (r === "athlete") {
        localStorage.setItem("athlete_hub_athlete_token", t);
      } else {
        localStorage.setItem("athlete_hub_staff_token", t);
        localStorage.setItem("athlete_hub_staff_role", r);
      }
    },
    [realm, token] as const,
  );
}
