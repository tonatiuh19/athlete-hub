/**
 * Production deploy (Vercel + TiDB Cloud) — `npm run deploy:prod`.
 *
 * Same toolkit as quicksanta / groundwork (Telegram answers, git safety, Vercel retry + follow,
 * test-data purge, release tag, Slack "What's new"), plus:
 *   • deploy lock (no two deploys at once, from any machine)
 *   • pending migrations can be applied in-flow (checksummed ledger, scripts/migrate.ts)
 *   • strict next-version rule (shared/deployVersion.ts: next patch / minor / major only)
 *   • post-deploy smoke test (health, DB, served version, homepage) with one-tap rollback
 *   • timing summary
 *
 * Flags:
 *   <version>            skip the version question (still validated)
 *   --full               also run the TiDB integration tests (purges test fixtures afterwards)
 *   --skip-checks        skip inline/migrations/typecheck/tests/env checks (emergencies only)
 *   --allow-dirty        ship uncommitted files (main, up to date, pushed, no secrets still apply)
 *   --no-release-notes   don't post to Slack (the deploy still counts as announced)
 *   --no-smoke           skip the post-deploy smoke test
 *   --stamp-only <v>     only record app_version (deploy already live) — npm run deploy:stamp-version
 */
import "dotenv/config";

import { spawn, spawnSync } from "child_process";
import { createInterface } from "readline/promises";
import fs from "fs";
import os from "os";
import path from "path";
import mysql from "mysql2/promise";
import { checkDeployVersion, parseSemver, allowedNextVersions, formatSemver } from "../shared/deployVersion";
import { checkApiIndexInline } from "./check-api-inline";
import { ask, notify, projectName } from "./deployAsk";
import { applyPending, connectWithRetry, migrationDbConfig, migrationStatus } from "./migrate";
import { collectReleaseChanges, markSnapshotAnnounced, postReleaseNotesToSlack, writeReleaseNotes } from "./releaseNotes";

const ARGV = process.argv.slice(2);
const FULL_TESTS = ARGV.includes("--full");
const SKIP_SMOKE = ARGV.includes("--no-smoke");
let silentReleaseNotes = false;

/** Production origin for the smoke test (local .env points at localhost). */
const SMOKE_URL = (process.env.DEPLOY_SMOKE_URL?.trim() || "https://triboosport.com").replace(/\/$/, "");

// ── timings ──────────────────────────────────────────────────────────────────
const timings: Array<[string, number]> = [];
async function timed<T>(label: string, fn: () => Promise<T>): Promise<T> {
  const t0 = Date.now();
  try {
    return await fn();
  } finally {
    timings.push([label, Date.now() - t0]);
  }
}
const fmtMs = (ms: number) => (ms >= 60_000 ? `${Math.floor(ms / 60_000)}m ${Math.round((ms % 60_000) / 1000)}s` : `${(ms / 1000).toFixed(1)}s`);

// ── DB ───────────────────────────────────────────────────────────────────────
function dbConfig(): mysql.ConnectionOptions {
  // TiDB Serverless drops idle sockets; never hold a conn across vercel --prod.
  return { ...migrationDbConfig(), multipleStatements: false, enableKeepAlive: true };
}

async function withDb<T>(fn: (conn: mysql.Connection) => Promise<T>): Promise<T> {
  const conn = await connectWithRetry(dbConfig());
  try {
    return await fn(conn);
  } finally {
    await conn.end().catch(() => undefined);
  }
}

async function readSetting(key: string): Promise<string | null> {
  return withDb(async (conn) => {
    const [rows] = await conn.query<mysql.RowDataPacket[]>(
      `SELECT setting_value FROM system_settings WHERE setting_key = ? LIMIT 1`,
      [key],
    );
    const v = rows[0]?.setting_value;
    return v == null ? null : String(v);
  });
}

async function writeSetting(key: string, value: string, description: string): Promise<void> {
  await withDb((conn) =>
    conn.execute(
      `INSERT INTO system_settings (setting_key, setting_value, description, updated_at)
       VALUES (?, ?, ?, NOW())
       ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), description = VALUES(description), updated_at = NOW()`,
      [key, value, description],
    ),
  );
}

const readAppVersion = () => readSetting("app_version");
const writeAppVersion = (v: string) =>
  writeSetting("app_version", v, "Current deployed application version shown in the site footer.");

// ── deploy lock ──────────────────────────────────────────────────────────────
// One deploy at a time across machines: a row in system_settings, taken atomically.
const LOCK_KEY = "deploy_lock";
const LOCK_STALE_MS = 45 * 60_000;
let lockHeld = false;
const lockOwner = `${os.userInfo().username}@${os.hostname()} pid ${process.pid}`;

async function acquireDeployLock(): Promise<void> {
  const now = Date.now();
  const payload = JSON.stringify({ owner: lockOwner, at: now });
  const taken = await withDb(async (conn) => {
    const [r] = await conn.execute<mysql.ResultSetHeader>(
      `INSERT IGNORE INTO system_settings (setting_key, setting_value, description, updated_at)
       VALUES (?, ?, 'Held while npm run deploy:prod runs (auto-expires after 45 min).', NOW())`,
      [LOCK_KEY, payload],
    );
    if (r.affectedRows === 1) return true;
    // Exists: take it over only when stale (crashed deploy).
    const [rows] = await conn.query<mysql.RowDataPacket[]>(
      `SELECT setting_value FROM system_settings WHERE setting_key = ? LIMIT 1`,
      [LOCK_KEY],
    );
    let held: { owner?: string; at?: number } = {};
    try {
      held = JSON.parse(String(rows[0]?.setting_value ?? "{}"));
    } catch {
      /* corrupt → treat as stale */
    }
    if (held.at && now - held.at < LOCK_STALE_MS) {
      throw new Error(
        `Another deploy is running (${held.owner ?? "unknown"}, started ${fmtMs(now - held.at)} ago). ` +
          `Wait for it, or if it crashed: delete the "${LOCK_KEY}" row in system_settings.`,
      );
    }
    const [u] = await conn.execute<mysql.ResultSetHeader>(
      `UPDATE system_settings SET setting_value = ?, updated_at = NOW() WHERE setting_key = ? AND setting_value = ?`,
      [payload, LOCK_KEY, String(rows[0]?.setting_value ?? "")],
    );
    if (u.affectedRows !== 1) throw new Error("Another deploy just took the lock. Try again in a moment.");
    console.log(`🔓 Took over a stale deploy lock (${held.owner ?? "unknown"}).`);
    return true;
  });
  lockHeld = taken;
}

async function releaseDeployLock(): Promise<void> {
  if (!lockHeld) return;
  lockHeld = false;
  await withDb((conn) =>
    conn.execute(`DELETE FROM system_settings WHERE setting_key = ? AND setting_value LIKE ?`, [
      LOCK_KEY,
      `%${lockOwner}%`,
    ]),
  ).catch(() => console.warn(`⚠️  Could not release the deploy lock: delete "${LOCK_KEY}" in system_settings.`));
}

/** Signal / exit paths: release synchronously-ish via a child process (event loop may be ending). */
function releaseDeployLockSync() {
  if (!lockHeld) return;
  lockHeld = false;
  // Credentials travel via the inherited env (never argv: visible in the process list).
  const script = `
    const m = require("mysql2/promise");
    (async () => {
      const c = await m.createConnection({
        host: process.env.DB_HOST, port: Number(process.env.DB_PORT), user: process.env.DB_USER,
        password: process.env.DB_PASSWORD, database: process.env.DB_NAME,
        ssl: process.env.DB_SSL === "false" ? undefined : { minVersion: "TLSv1.2" },
      });
      await c.execute("DELETE FROM system_settings WHERE setting_key = ? AND setting_value LIKE ?",
        [process.env.LOCK_KEY, "%" + process.env.LOCK_OWNER + "%"]);
      await c.end();
    })().catch(() => process.exit(1));`;
  spawnSync(process.execPath, ["-e", script], {
    stdio: "ignore",
    timeout: 20_000,
    env: {
      ...process.env,
      NODE_PATH: path.resolve(process.cwd(), "node_modules"),
      LOCK_KEY,
      LOCK_OWNER: lockOwner,
    },
  });
}

// ── state for abort / cleanup ────────────────────────────────────────────────
let testsRunning = false;
let interrupted = false;
let purged = false;
let testsStarted = false;
let stage = "starting";

/** Removes every integration-test fixture from the shared DB, synchronously (safe in signal paths). */
function purgeTestData(reason: string) {
  console.log(`\n🧹 ${reason}: purging test data from the shared DB...\n`);
  for (let attempt = 1; attempt <= 3; attempt++) {
    const r = spawnSync("npm", ["run", "test:cleanup-fixtures"], { stdio: "inherit", env: process.env });
    purged = r.status === 0;
    if (purged || attempt === 3) break;
    console.log(`\n⏳ Cleanup failed; retrying (${attempt}/2)...\n`);
    spawnSync("sleep", [String(attempt * 5)]);
  }
  console.log(purged ? "\n✅ Test data cleaned up.\n" : "\n⚠️ Cleanup failed. Run: npm run test:cleanup-fixtures\n");
}

/** Failed tests from the last run (written by scripts/vitestProgressReporter.ts). */
function failedTestsSummary(): string {
  try {
    const list = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), "node_modules/.cache/dl-test-failures.json"), "utf8"),
    ) as string[];
    if (!list.length) return "";
    return `\n${list.slice(0, 5).map((t) => `• ${t}`).join("\n")}${list.length > 5 ? `\n… and ${list.length - 5} more` : ""}`;
  } catch {
    return "";
  }
}

const tgSafe = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

async function notifyAbort(reason: string): Promise<void> {
  const tests = stage === "tests" ? failedTestsSummary() : "";
  const cleanup = testsStarted
    ? purged
      ? "\n🧹 Test data cleaned up."
      : "\n⚠️ Test data cleanup did not finish: run npm run test:cleanup-fixtures"
    : "";
  const live = stage === "after going live" || stage === "smoke test" || stage === "release notes";
  const text = `❌ <b>${tgSafe(projectName)} deploy aborted</b> (during ${tgSafe(stage)})\n${tgSafe(reason).slice(0, 600)}${tgSafe(tests)}${cleanup}\n${live ? "⚠️ The new version IS live." : "Nothing new went live."}`;
  await Promise.race([notify(text), new Promise((r) => setTimeout(r, 10_000))]);
}

function installInterruptCleanup() {
  const onSignal = (signal: NodeJS.Signals) => {
    if (interrupted) process.exit(130);
    interrupted = true;
    console.log(`\n⛔ ${signal}: deploy aborted (Ctrl+C again to skip the cleanup).`);
    setTimeout(() => {
      if (testsStarted && FULL_TESTS) purgeTestData("Aborted");
      releaseDeployLockSync();
      void notifyAbort(`Stopped by hand (${signal === "SIGINT" ? "Ctrl+C" : signal}).`).finally(() => process.exit(130));
    }, testsRunning ? 1500 : 0);
  };
  process.on("SIGINT", onSignal);
  process.on("SIGTERM", onSignal);
}

// ── processes ────────────────────────────────────────────────────────────────
async function runCommand(command: string, args: string[], env: NodeJS.ProcessEnv = process.env) {
  await new Promise<void>((resolve, reject) => {
    const child = spawn(command, args, { stdio: "inherit", shell: false, env });
    child.on("error", reject);
    child.on("exit", (code, signal) => {
      if (code === 0) return resolve();
      const why = code != null ? `exit code ${code}` : `signal ${signal ?? "unknown"} (killed, not a test failure)`;
      reject(new Error(`${command} ${args.join(" ")} failed with ${why}`));
    });
  });
}

async function captureCommand(command: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"], shell: false, env: process.env });
    let out = "";
    child.stdout.on("data", (d) => (out += String(d)));
    child.stderr.on("data", (d) => (out += String(d)));
    child.on("error", reject);
    child.on("exit", (code) =>
      code === 0 ? resolve(out) : reject(new Error(`${command} ${args.join(" ")} failed with exit code ${code ?? "unknown"}`)),
    );
  });
}

// ── Vercel upload that survives the CLI's "fetch failed" ─────────────────────
function parseVercelDeploymentUrl(output: string): string | null {
  const urls = output.match(/https:\/\/[a-z0-9-]+\.vercel\.app/gi) || [];
  return urls.length ? urls[urls.length - 1] : null;
}

function parseVercelInspectStatus(output: string): "ready" | "error" | "building" | null {
  const m = output.match(/status\s+●?\s*(\w+)/i);
  if (!m) return null;
  const st = m[1].toLowerCase();
  if (st === "ready") return "ready";
  if (st === "error" || st === "canceled" || st === "cancelled") return "error";
  return "building";
}

const NETWORK_ERROR = /fetch failed|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|socket hang up|UND_ERR|network/i;

/** Retries only when the connection drops BEFORE a deployment exists (content-addressed upload: no double deploy). */
async function vercelProdDeploy(extraArgs: string[], env: NodeJS.ProcessEnv, attempts = 3): Promise<string | null> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await vercelProdDeployOnce(extraArgs, env);
    } catch (e) {
      const err = e as Error & { retryable?: boolean };
      if (!err.retryable || attempt >= attempts) throw err;
      const wait = attempt * 10;
      console.log(`\n🔁 The connection to Vercel dropped before the deployment was created (attempt ${attempt}/${attempts}). Retrying in ${wait}s…`);
      await new Promise((r) => setTimeout(r, wait * 1000));
    }
  }
}

async function vercelProdDeployOnce(extraArgs: string[], env: NodeJS.ProcessEnv): Promise<string | null> {
  let output = "";
  const code = await new Promise<number | null>((resolve, reject) => {
    const child = spawn("npx", ["vercel", "--prod", ...extraArgs], { stdio: ["inherit", "pipe", "pipe"], shell: false, env });
    child.stdout.on("data", (d) => {
      output += String(d);
      process.stdout.write(d);
    });
    child.stderr.on("data", (d) => {
      output += String(d);
      process.stderr.write(d);
    });
    child.on("error", reject);
    child.on("exit", resolve);
  });
  const url = parseVercelDeploymentUrl(output);
  if (code === 0) return url;
  if (!url || !NETWORK_ERROR.test(output)) {
    const err = new Error(`npx vercel --prod failed with exit code ${code ?? "unknown"}`) as Error & { retryable?: boolean };
    err.retryable = !url && NETWORK_ERROR.test(output);
    throw err;
  }
  console.log(`\n⏳ The Vercel CLI lost its connection, but the deployment was created. Following it: ${url}`);
  const deadline = Date.now() + 25 * 60_000;
  let misses = 0;
  while (Date.now() < deadline) {
    let st: ReturnType<typeof parseVercelInspectStatus> = null;
    try {
      st = parseVercelInspectStatus(await captureCommand("npx", ["vercel", "inspect", url]));
    } catch {
      st = null;
    }
    if (st === "ready") {
      console.log("✅ Vercel deployment is Ready and live.");
      return url;
    }
    if (st === "error") throw new Error(`Vercel deployment failed: ${url} (open it on vercel.com for the build log)`);
    if (st === null && ++misses >= 10) throw new Error(`Couldn't read the Vercel deployment status 10 times in a row: ${url}`);
    if (st !== null) misses = 0;
    await new Promise((r) => setTimeout(r, 15_000));
  }
  throw new Error(`Vercel deployment still not Ready after 25 minutes: ${url}`);
}

// ── git: deploy only what is committed and pushed on main ────────────────────
const SECRET_FILE = /(^|\/)(\.env(?!\.example$)(\..*)?|.*\.(pem|key|p12|pfx)|id_rsa.*|.*credentials.*\.json)$/i;
const git = (args: string[]) => captureCommand("git", args).then((o) => o.trim());
const statusFiles = (porcelain: string) =>
  porcelain
    .split("\n")
    .filter(Boolean)
    .map((line) => line.slice(3).replace(/^.* -> /, ""));

async function assertGitReady(allowDirty: boolean): Promise<void> {
  const branch = await git(["rev-parse", "--abbrev-ref", "HEAD"]);
  if (branch !== "main") throw new Error(`Deploys run from main only (you are on "${branch}"). Merge into main first.`);
  const files = statusFiles(await captureCommand("git", ["status", "--porcelain"]));
  const secrets = files.filter((f) => SECRET_FILE.test(f));
  if (secrets.length) throw new Error(`These look like secrets and must never be uploaded: ${secrets.join(", ")}. Add them to .gitignore first.`);
  if (files.length && !allowDirty) {
    const list = files.slice(0, 10).map((f) => `   ${f}`).join("\n");
    throw new Error(
      `${files.length} uncommitted change(s) appeared during the checks. Commit and push to main first (or pass --allow-dirty):\n${list}${files.length > 10 ? `\n   … and ${files.length - 10} more` : ""}`,
    );
  }
  await runCommand("git", ["fetch", "--quiet", "origin", "main"]);
  const behind = Number(await git(["rev-list", "--count", "HEAD..origin/main"])) || 0;
  if (behind > 0) throw new Error(`main is ${behind} commit(s) behind origin/main. Pull first (git pull --rebase), then deploy.`);
  const ahead = Number(await git(["rev-list", "--count", "origin/main..HEAD"])) || 0;
  if (ahead > 0) throw new Error(`main has ${ahead} commit(s) not pushed to origin. Run git push origin main, then deploy.`);
}

/** Rule-based suggestion from the changed files, e.g. "feat: events, staff, api (+12 files)". */
function suggestCommitMessage(porcelain: string): string {
  const lines = porcelain.split("\n").filter(Boolean);
  const files = statusFiles(porcelain);
  const added = lines.filter((l) => l.startsWith("??") || l[0] === "A").map((l) => l.slice(3));
  const isDoc = (f: string) => /\.(md|mdc)$/.test(f);
  const isTest = (f: string) => /\.(test|spec)\.tsx?$/.test(f);
  const type = files.every(isDoc)
    ? "docs"
    : files.every((f) => isTest(f) || isDoc(f))
      ? "test"
      : added.some((f) => /^(client\/(pages|components)|database\/migrations)\//.test(f)) || files.includes("api/index.ts")
        ? "feat"
        : files.every((f) => /^(scripts|\.cursor|\.claude)\/|^package(-lock)?\.json$|\.config\.ts$/.test(f) || isDoc(f))
          ? "chore"
          : "fix";
  const area = (f: string) => {
    if (f.startsWith("client/i18n/")) return null;
    if (isTest(f) || isDoc(f)) return null;
    const m = f.match(/^client\/(?:pages|components)\/(?:staff\/|events\/)?([^/.]+)/);
    if (m) return m[1].replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
    if (f.startsWith("database/")) return "database";
    if (f.startsWith("scripts/")) return "deploy scripts";
    if (f === "api/index.ts" || f === "api/swagger.yaml") return "api";
    return f.split("/")[0].replace(/^\./, "");
  };
  const counts = new Map<string, number>();
  for (const f of files) {
    const a = area(f);
    if (a) counts.set(a, (counts.get(a) || 0) + 1);
  }
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([a]) => a);
  const extra = files.length > 1 ? ` (+${files.length} files)` : "";
  return `${type}: ${top.length ? top.join(", ") : "update"}${extra}`;
}

async function resolveGit(allowDirty: boolean): Promise<void> {
  while (true) {
    const branch = await git(["rev-parse", "--abbrev-ref", "HEAD"]);
    if (branch !== "main") throw new Error(`Deploys run from main only (you are on "${branch}"). Merge into main first.`);
    await runCommand("git", ["fetch", "--quiet", "origin", "main"]);
    const behind = Number(await git(["rev-list", "--count", "HEAD..origin/main"])) || 0;
    if (behind > 0) throw new Error(`main is ${behind} commit(s) behind origin/main. Pull first (git pull --rebase), then deploy.`);
    const porcelain = await captureCommand("git", ["status", "--porcelain"]);
    const files = statusFiles(porcelain);
    const secrets = files.filter((f) => SECRET_FILE.test(f));
    if (secrets.length) throw new Error(`These look like secrets and must never be committed or uploaded: ${secrets.join(", ")}. Add them to .gitignore first.`);
    const dirty = files.length > 0 && !allowDirty;
    const ahead = Number(await git(["rev-list", "--count", "origin/main..HEAD"])) || 0;
    if (!dirty && !ahead) {
      if (files.length) console.log(`\n⚠️  --allow-dirty: ${files.length} uncommitted change(s) will ship without being committed.`);
      return;
    }
    const suggested = dirty ? suggestCommitMessage(porcelain) : "";
    const what = dirty
      ? `${files.length} uncommitted change(s)${ahead ? ` and ${ahead} unpushed commit(s)` : ""} on main`
      : `${ahead} commit(s) on main not pushed to origin`;
    console.log(`\n📝 ${what}.`);
    const a = await ask(`${what}. Deploys only ship what is on origin/main.`, [
      ...(dirty
        ? [
            { key: "suggested", label: `Commit + push: "${suggested}"` },
            { key: "custom", label: "Commit + push with my own message", text: "Commit message:" },
          ]
        : [{ key: "push", label: `Push ${ahead} commit(s) to origin/main` }]),
      { key: "manual", label: "I'll handle it in the terminal (wait for me)" },
      { key: "abort", label: "Abort the deploy" },
    ]);
    if (a.key === "abort") throw new Error("Deploy cancelled.");
    if (a.key === "manual") {
      await waitForCleanMain();
      continue;
    }
    if (dirty) {
      const message = a.key === "custom" && a.text ? a.text : suggested;
      await runCommand("git", ["add", "-A"]);
      await runCommand("git", ["commit", "--quiet", "-m", message]);
      console.log(`✅ Committed: ${message}`);
    }
    await runCommand("git", ["push", "origin", "main"]);
    console.log("✅ Pushed to origin/main.");
  }
}

async function waitForCleanMain(): Promise<void> {
  console.log("\n⏳ Waiting for you: commit and push to main in another terminal tab. Press Enter here to re-check now, or Ctrl+C to abort.");
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const enter = () => rl.question("").then(() => undefined);
  try {
    let pending = enter();
    while (true) {
      const clean = !(await captureCommand("git", ["status", "--porcelain"])).trim();
      await runCommand("git", ["fetch", "--quiet", "origin", "main"]).catch(() => undefined);
      const ahead = Number(await git(["rev-list", "--count", "origin/main..HEAD"]).catch(() => "1")) || 0;
      if (clean && !ahead) {
        console.log("✅ main is clean and pushed. Continuing...");
        return;
      }
      const tick = await Promise.race([pending.then(() => "enter"), new Promise((r) => setTimeout(() => r("tick"), 5000))]);
      if (tick === "enter") pending = enter();
    }
  } finally {
    rl.close();
  }
}

async function tagRelease(version: string): Promise<void> {
  const tag = `v${version.replace(/^v/i, "")}`;
  try {
    if (await git(["tag", "--list", tag])) {
      console.log(`ℹ️  Tag ${tag} already exists; not moving it.`);
      return;
    }
    await runCommand("git", ["tag", "-a", tag, "-m", `Production release ${version}`]);
    await runCommand("git", ["push", "origin", tag]);
    console.log(`✅ Tagged and pushed ${tag}.`);
  } catch (e) {
    console.warn(`⚠️  Deploy is live, but tagging failed (${e instanceof Error ? e.message : String(e)}). Run: git tag -a ${tag} -m "Production release ${version}" && git push origin ${tag}`);
  }
}

// ── version (strict: next patch / minor / major only) ─────────────────────────
async function promptForVersion(currentVersion: string | null): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    while (true) {
      const check = checkDeployVersion((await rl.question("✏️  Enter deploy version: ")).trim(), currentVersion);
      if (check.ok === false) {
        console.log(`❌ ${check.reason}`);
        continue;
      }
      return check.version;
    }
  } finally {
    rl.close();
  }
}

async function chooseVersion(current: string | null): Promise<string> {
  const cur = current?.trim() || "";
  console.log(`\n🏷️  Current production version: ${cur || "not set"}`);
  const parts = parseSemver(cur);
  const [patch, minor, major] = parts ? allowedNextVersions(parts).map(formatSemver) : [null, null, null];
  while (true) {
    const a = await ask(`Release version (now ${cur || "not set"})`, [
      ...(patch ? [{ key: "patch", label: `${patch} (patch: fixes, suggested)` }] : []),
      ...(minor ? [{ key: "minor", label: `${minor} (minor: new features)` }] : []),
      ...(major ? [{ key: "major", label: `${major} (major: big change)` }] : []),
      { key: "custom", label: "Custom version", text: "Version:" },
      { key: "manual", label: "I'll type it in the terminal (wait for me)" },
      { key: "abort", label: "Abort the deploy" },
    ]);
    if (a.key === "abort") throw new Error("Deploy cancelled.");
    if (a.key === "manual") return promptForVersion(current);
    const picked = a.key === "patch" ? patch : a.key === "minor" ? minor : a.key === "major" ? major : a.text ?? "";
    const check = checkDeployVersion(String(picked ?? ""), current);
    if (check.ok === false) {
      console.log(`❌ ${check.reason}`);
      await notify(`⚠️ ${tgSafe(check.reason)}`);
      continue;
    }
    return check.version;
  }
}

// ── pre-deploy checks ────────────────────────────────────────────────────────
/** Code reads columns created by migrations: pending ones are applied (after asking) or block the deploy. */
async function checkMigrations(): Promise<void> {
  const conn = await connectWithRetry();
  try {
    const status = await migrationStatus(conn);
    if (status.applied.length === 0) {
      throw new Error(
        "schema_migrations is empty — the ledger was never initialised. If every file in database/migrations was already applied by hand, run once: npm run db:migrate:baseline",
      );
    }
    if (status.edited.length) {
      console.warn(`⚠️  Applied migrations edited after they ran (add a new migration instead):\n   ${status.edited.join("\n   ")}`);
    }
    if (!status.pending.length) {
      console.log(`✅ Database migrations up to date (${status.applied.length}).\n`);
      return;
    }
    const names = status.pending.map((f) => f.filename);
    console.log(`\n⏳ Pending migrations (the new code needs them):\n   ${names.join("\n   ")}`);
    const a = await ask(`${names.length} pending migration(s): ${names.join(", ")}`, [
      { key: "apply", label: `Apply ${names.length} migration(s) to production now` },
      { key: "abort", label: "Abort the deploy" },
    ]);
    if (a.key !== "apply") throw new Error("Deploy cancelled: pending migrations.");
    await applyPending(conn, status.pending);
    await notify(`🗄️ <b>${tgSafe(projectName)}</b>: applied ${names.length} migration(s).`);
    console.log("ℹ️  Remember: database/schema.sql must reflect these migrations.\n");
  } finally {
    await conn.end().catch(() => undefined);
  }
}

async function runPreDeployChecks() {
  console.log("\n🧪 Pre-deploy checks: api inline + migrations + typecheck + tests + env...\n");

  stage = "api inline check";
  const inline = checkApiIndexInline();
  console.log(inline.report);
  if (!inline.ok) throw new Error("api/index.ts has disallowed relative runtime imports — fix before deploying to Vercel.");

  stage = "migrations";
  await timed("Migrations", checkMigrations);

  stage = "typecheck";
  await timed("Typecheck", () => runCommand("npm", ["run", "typecheck"]));
  console.log("\n✅ Typecheck passed.\n");

  testsRunning = true;
  testsStarted = true;
  purged = false;
  try {
    const progress = process.stdout.isTTY ? ["--reporter=./scripts/vitestProgressReporter.ts"] : [];
    stage = "tests";
    // Default: unit + UI + mocked API (no writes to the shared TiDB). --full adds *.integration.test.ts.
    const scope = FULL_TESTS ? [] : ["--exclude", "**/*.integration.test.ts"];
    console.log(
      FULL_TESTS
        ? "🧪 Full suite (incl. TiDB integration tests)…\n"
        : "🧪 Fast suite (unit + UI + mocked API). Pass --full to include the TiDB integration tests.\n",
    );
    await timed("Tests", () =>
      runCommand("npx", ["vitest", "--run", "--config", "vitest.config.ts", ...scope, ...progress]),
    ).catch((e) => {
      throw interrupted ? e : new Error(`Tests failed.${failedTestsSummary() ? "" : ` (${e instanceof Error ? e.message : e})`}`);
    });
    console.log("\n✅ Tests passed. Continuing to deploy...\n");
  } finally {
    testsRunning = false;
    if (!interrupted) {
      if (FULL_TESTS) purgeTestData("Tests finished");
      else purged = true;
    }
  }
  if (!purged) throw new Error("Test data cleanup failed, so staff could see test rows. Run npm run test:cleanup-fixtures, then deploy again.");

  stage = "production env check";
  await timed("Env check", checkProductionEnv);
}

/** Runtime env vars that nothing else catches before deploy (a missing one only shows up as a 503 in prod). */
const REQUIRED_PROD_ENV: Array<{ name: string; why: string; fix: string; alias?: string }> = [
  { name: "DB_HOST", why: "TiDB Cloud connection (every API call)", fix: "TiDB Cloud → Connect → copy host to Vercel Production" },
  { name: "DB_PORT", why: "TiDB Cloud connection", fix: "Add DB_PORT (4000) to Vercel Production" },
  { name: "DB_USER", why: "TiDB Cloud connection", fix: "TiDB Cloud → Connect → copy user to Vercel Production" },
  { name: "DB_PASSWORD", why: "TiDB Cloud connection", fix: "TiDB Cloud → Connect → reset/copy password to Vercel Production" },
  { name: "DB_NAME", why: "TiDB Cloud database name", fix: "Add DB_NAME to Vercel Production" },
  { name: "JWT_SECRET", why: "athlete / staff sessions (a missing one logs everybody out on each cold start)", fix: "Add a long random JWT_SECRET to Vercel Production" },
  { name: "RESEND_API_KEY", why: "OTP codes, confirmations and broadcasts", fix: "Resend → API Keys → add to Vercel Production" },
  { name: "SMTP_FROM", why: "sender address for every email (verified Resend domain)", fix: 'Add SMTP_FROM, e.g. "Triboo Sport <hola@triboosport.com>"' },
  { name: "STRIPE_SECRET_KEY", why: "card / OXXO / SPEI checkout and Connect payouts", fix: "Stripe → Developers → API keys → add the secret key to Vercel Production" },
  { name: "VITE_STRIPE_PUBLISHABLE_KEY", alias: "STRIPE_PUBLISHABLE_KEY", why: "the card fields in checkout (needed at build time)", fix: "Stripe → Developers → API keys → add the publishable key to Vercel Production" },
  { name: "STRIPE_WEBHOOK_SECRET", why: "confirming registrations after payment (incl. OXXO / SPEI paid days later) and spot holds", fix: "Stripe → Webhooks → https://triboosport.com/api/webhooks/stripe (payment_intent.succeeded / payment_failed / canceled / requires_action, account.updated) → copy signing secret" },
  { name: "MP_CLIENT_ID", why: "Mercado Pago organizer connection (OAuth)", fix: "Mercado Pago → Tus integraciones → copy client id to Vercel Production" },
  { name: "MP_CLIENT_SECRET", why: "Mercado Pago OAuth", fix: "Mercado Pago → Tus integraciones → copy client secret" },
  { name: "MP_PLATFORM_ACCESS_TOKEN", why: "Mercado Pago marketplace API calls (OAuth exchange, webhooks fallback)", fix: "Mercado Pago Developers → Tus integraciones → app → Credenciales de producción → Access Token" },
  { name: "MP_PLATFORM_PUBLIC_KEY", why: "the Mercado Pago card form (Payment Brick) in checkout", fix: "Mercado Pago Developers → app → Credenciales de producción → Public Key" },
  { name: "MP_TOKEN_ENCRYPTION_KEY", why: "encrypting organizer Mercado Pago tokens at rest", fix: "Add a 32-byte random key (base64) to Vercel Production" },
  { name: "MP_WEBHOOK_SECRET", why: "verifying Mercado Pago payment webhooks", fix: "Mercado Pago → Webhooks → copy the secret signature" },
  { name: "CLERK_SECRET_KEY", why: "Google / Apple sign-in for athletes", fix: "Clerk → API keys → add the secret key to Vercel Production" },
  { name: "CRON_SECRET", why: "protects the cron endpoints (simulations cleanup, event lifecycle)", fix: "Add CRON_SECRET (long random string); Vercel sends it to crons automatically" },
  { name: "PUBLIC_APP_URL", why: "absolute links in emails, OAuth redirects, CSRF origin", fix: "Add PUBLIC_APP_URL=https://triboosport.com" },
];

async function checkProductionEnv() {
  console.log("\n🔐 Checking Vercel production env vars...\n");
  let listing: string;
  try {
    listing = await captureCommand("npx", ["vercel", "env", "ls", "production"]);
  } catch (err) {
    console.log(`⚠️  Could not list Vercel env vars (${(err as Error).message}). Skipping env check.`);
    return;
  }
  const names = new Set(
    listing
      .split("\n")
      .map((line) => line.trim().split(/\s+/)[0])
      .filter((n) => /^[A-Z][A-Z0-9_]*$/.test(n)),
  );
  const missing = REQUIRED_PROD_ENV.filter((v) => !names.has(v.name) && !(v.alias && names.has(v.alias)));
  if (!missing.length) {
    console.log("✅ Required production env vars present.\n");
    return;
  }
  for (const v of missing) console.log(`❌ Missing ${v.name} in Vercel Production — needed for ${v.why}.\n   Fix: ${v.fix}`);
  const a = await ask(`Missing in Vercel Production: ${missing.map((v) => v.name).join(", ")}. Those features return 503 until added.`, [
    { key: "abort", label: "Abort and add them first (recommended)" },
    { key: "deploy", label: "Deploy anyway" },
  ]);
  if (a.key !== "deploy") throw new Error("Deploy cancelled: missing production env vars.");
}

// ── post-deploy smoke test ───────────────────────────────────────────────────
async function getJson(url: string): Promise<{ status: number; body: any }> {
  const r = await fetch(url, { headers: { "cache-control": "no-cache" }, signal: AbortSignal.timeout(15_000) });
  let body: any = null;
  try {
    body = await r.json();
  } catch {
    /* not JSON */
  }
  return { status: r.status, body };
}

/**
 * Production must answer with the new build: DB reachable, served version = the one just stamped,
 * homepage renders. Retries ~2 min (alias propagation / cold starts). Returns the failures.
 */
async function smokeTest(version: string): Promise<string[]> {
  const deadline = Date.now() + 120_000;
  let failures: string[] = [];
  while (true) {
    failures = [];
    try {
      const h = await getJson(`${SMOKE_URL}/api/health`);
      if (h.status !== 200 || h.body?.database !== "connected") failures.push(`/api/health → ${h.status} ${JSON.stringify(h.body ?? {})}`);
    } catch (e) {
      failures.push(`/api/health unreachable (${(e as Error).message})`);
    }
    try {
      const v = await getJson(`${SMOKE_URL}/api/config/app-version`);
      if (v.body?.version !== version) failures.push(`/api/config/app-version → ${v.body?.version ?? v.status} (expected ${version})`);
    } catch (e) {
      failures.push(`/api/config/app-version unreachable (${(e as Error).message})`);
    }
    try {
      const home = await fetch(`${SMOKE_URL}/`, { signal: AbortSignal.timeout(15_000) });
      const html = await home.text();
      if (home.status !== 200 || !/<div id="root"/.test(html)) failures.push(`homepage → ${home.status}`);
    } catch (e) {
      failures.push(`homepage unreachable (${(e as Error).message})`);
    }
    if (!failures.length || Date.now() > deadline) return failures;
    await new Promise((r) => setTimeout(r, 10_000));
  }
}

async function offerRollback(failures: string[], version: string): Promise<void> {
  const list = failures.map((f) => `• ${f}`).join("\n");
  console.error(`\n🚨 Smoke test failed on ${SMOKE_URL}:\n${list}`);
  await notify(`🚨 <b>${tgSafe(projectName)} ${tgSafe(version)} smoke test failed</b>\n${tgSafe(list)}`);
  const a = await ask(`Smoke test failed on ${SMOKE_URL}. Roll production back to the previous deployment?`, [
    { key: "rollback", label: "Roll back now (vercel rollback)" },
    { key: "keep", label: "Keep this version live (I'll investigate)" },
  ]);
  if (a.key !== "rollback") {
    console.log("ℹ️  Kept live. Roll back later with: npx vercel rollback");
    return;
  }
  await runCommand("npx", ["vercel", "rollback", "--yes"]);
  console.log("⏪ Rolled back to the previous production deployment.");
  console.log(`   app_version still says ${version}: fix with npm run deploy:stamp-version -- <previous version>`);
  await notify(`⏪ <b>${tgSafe(projectName)}</b> rolled back after a failed smoke test.`);
}

// ── release notes ────────────────────────────────────────────────────────────
async function announceRelease(version: string): Promise<void> {
  try {
    const lastSnapshot = await readSetting("release_notes_snapshot");
    const changes = collectReleaseChanges(lastSnapshot);
    const saveSnapshot = async () => {
      if (!changes.snapshot) return;
      markSnapshotAnnounced(changes.snapshot);
      await writeSetting("release_notes_snapshot", changes.snapshot, "Code snapshot last announced in Slack release notes (deploy-prod).");
    };
    if (silentReleaseNotes) {
      await saveSnapshot();
      console.log("🤫 --no-release-notes: nothing posted; this deploy is marked as announced.");
      return;
    }
    if (!changes.hasBaseline) {
      await saveSnapshot();
      console.log("ℹ️  Release notes baseline recorded. The next deploy announces only new changes.");
      return;
    }
    if (!(await postReleaseNotesToSlack(await writeReleaseNotes(version, changes)))) return;
    console.log("📣 Release notes posted to Slack.");
    await saveSnapshot();
  } catch (e) {
    console.warn(`⚠️  Release announcement skipped: ${e instanceof Error ? e.message : String(e)}`);
  }
}

// ── main ─────────────────────────────────────────────────────────────────────
async function main() {
  if (ARGV[0] === "--stamp-only") {
    const check = checkDeployVersion((ARGV[1] || "").trim(), null);
    if (check.ok === false) throw new Error(`Usage: npm run deploy:stamp-version -- <MAJOR.MINOR.PATCH> (${check.reason})`);
    await writeAppVersion(check.version);
    console.log(`✅ app_version set to ${check.version}.`);
    return;
  }
  const started = Date.now();
  installInterruptCleanup();
  dbConfig(); // validate DB env before anything long

  const skipChecks = ARGV.includes("--skip-checks") || process.env.SKIP_DEPLOY_CHECKS === "1" || process.env.SKIP_DEPLOY_CHECKS === "true";
  const allowDirty = ARGV.includes("--allow-dirty");
  silentReleaseNotes = ARGV.includes("--no-release-notes");
  const OWN_FLAGS = new Set(["--skip-checks", "--allow-dirty", "--full", "--no-release-notes", "--no-smoke", "--skip-tests"]);
  const filteredArgs = ARGV.filter((arg) => !OWN_FLAGS.has(arg));
  const explicitVersion = filteredArgs.find((arg) => !arg.startsWith("-")) ?? "";
  const vercelArgs = filteredArgs.filter((arg) => arg !== explicitVersion);

  stage = "deploy lock";
  await acquireDeployLock();
  try {
    stage = "git check";
    await timed("Git", () => resolveGit(allowDirty));
    const sha = (await git(["rev-parse", "--short", "HEAD"])).slice(0, 12);
    await notify(`🧪 <b>${tgSafe(projectName)} deploy</b>: checks started on <code>${sha}</code>${FULL_TESTS ? " (full suite)" : ""}.`);

    if (!skipChecks) await runPreDeployChecks();
    else console.log("\n⚠️  Skipping pre-deploy checks (--skip-checks / SKIP_DEPLOY_CHECKS).\n");

    // Again after the checks: nothing committed, pulled or edited meanwhile slips into the upload.
    stage = "git re-check after the tests";
    await assertGitReady(allowDirty);

    const currentVersion = await readAppVersion();
    let deployVersion: string;
    if (explicitVersion) {
      const check = checkDeployVersion(explicitVersion.trim(), currentVersion);
      if (check.ok === false) throw new Error(check.reason);
      deployVersion = check.version;
    } else {
      stage = "version question";
      deployVersion = await chooseVersion(currentVersion);
    }

    console.log(`\n🚀 Starting Vercel production deploy for version ${deployVersion}...\n`);
    stage = "Vercel upload";
    const env = { ...process.env, VITE_APP_VERSION: deployVersion, APP_VERSION: deployVersion };
    const deploymentUrl = await timed("Vercel build + deploy", () =>
      vercelProdDeploy(
        ["--build-env", `VITE_APP_VERSION=${deployVersion}`, "--build-env", `APP_VERSION=${deployVersion}`, ...vercelArgs],
        env,
      ),
    );
    stage = "after going live";

    // Live already: a network blip on the version stamp must not read as a failed deploy.
    let stamped = false;
    for (let attempt = 1; attempt <= 4 && !stamped; attempt++) {
      try {
        await writeAppVersion(deployVersion);
        stamped = true;
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (attempt === 4) {
          console.warn(`\n⚠️  Deploy is LIVE, but saving app_version ${deployVersion} failed (${msg}).\n   Run: npm run deploy:stamp-version -- ${deployVersion}`);
          break;
        }
        console.warn(`⏳ Saving app_version failed (${msg}); retrying (${attempt}/3)...`);
        await new Promise((r) => setTimeout(r, attempt * 5_000));
      }
    }

    await tagRelease(deployVersion);

    if (!SKIP_SMOKE && stamped) {
      stage = "smoke test";
      console.log(`\n🩺 Smoke test on ${SMOKE_URL} …`);
      const failures = await timed("Smoke test", () => smokeTest(deployVersion));
      if (failures.length) {
        await offerRollback(failures, deployVersion);
      } else {
        console.log("✅ Smoke test passed: health, database, version and homepage OK.");
      }
    }

    console.log(`\n🎉 Production deploy succeeded! ${projectName} ${deployVersion} is live${deploymentUrl ? ` (${deploymentUrl})` : ""}.`);
    await notify(`🎉 <b>${tgSafe(projectName)} ${tgSafe(deployVersion)} is live.</b> (${fmtMs(Date.now() - started)})`);
    stage = "release notes";
    await announceRelease(deployVersion);

    console.log("\n⏱️  Summary");
    for (const [label, ms] of timings) console.log(`   ${label.padEnd(24)} ${fmtMs(ms)}`);
    console.log(`   ${"Total".padEnd(24)} ${fmtMs(Date.now() - started)}`);
  } finally {
    await releaseDeployLock();
  }
}

main().catch(async (error) => {
  const msg = error instanceof Error ? error.message : String(error);
  console.error(`\n❌ Deploy aborted: ${msg}`);
  if (interrupted) return; // the signal handler owns cleanup + exit
  if (testsStarted && !purged && FULL_TESTS) purgeTestData("Deploy aborted");
  await releaseDeployLock();
  await notifyAbort(msg);
  process.exit(1);
});
