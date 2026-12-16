import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { E2E_STATE_FILE } from "./constants";

/** Seed via tsx (needs the app's createSession) and persist state for specs + teardown. */
export default function globalSetup() {
  const out = execFileSync("npx", ["tsx", "tests/e2e/support/seed.ts"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  });
  const line = out.split("\n").find((l) => l.startsWith("@@E2E_STATE@@"));
  if (!line) throw new Error(`E2E seed produced no state:\n${out}`);
  fs.writeFileSync(E2E_STATE_FILE, line.slice("@@E2E_STATE@@".length));
}
