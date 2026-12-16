import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { E2E_STATE_FILE } from "./constants";
import { stopStripeListener } from "./stripe-listener";

export default function globalTeardown() {
  stopStripeListener();
  if (process.env.E2E_KEEP_DATA === "1") return;
  execFileSync("npx", ["tsx", "tests/e2e/support/teardown.ts", E2E_STATE_FILE], { stdio: "inherit" });
  fs.rmSync(E2E_STATE_FILE, { force: true });
}
