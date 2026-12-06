/**
 * Database migrations for TiDB Cloud (MySQL 8 compatible), tracked in `schema_migrations`.
 *
 *   npm run db:migrate                 apply every pending file in database/migrations (asks first)
 *   npm run db:migrate -- --yes        apply without asking
 *   npm run db:migrate -- --dry-run    list what would run, change nothing
 *   npm run db:migrate:status          applied / pending / edited-after-apply
 *   npm run db:migrate:baseline        record every current file as applied WITHOUT running it
 *                                      (one-time, for migrations that were applied by hand)
 *
 * Better than a shell loop over `mysql`: no mysql CLI needed, each file's SHA-256 is stored so an
 * applied migration that is edited later is flagged, and a failing file stops the run with the
 * exact statement error (it is never silently marked as applied).
 */
import "dotenv/config";

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import mysql from "mysql2/promise";

export const MIGRATIONS_DIR = path.resolve(process.cwd(), "database/migrations");

export interface MigrationFile {
  filename: string;
  checksum: string;
  sql: string;
}

export interface MigrationStatus {
  applied: string[];
  pending: MigrationFile[];
  /** Applied files whose content changed since they ran (review: never edit applied migrations). */
  edited: string[];
}

function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

export function migrationDbConfig(): mysql.ConnectionOptions {
  return {
    host: requireEnv("DB_HOST"),
    port: Number(requireEnv("DB_PORT")),
    user: requireEnv("DB_USER"),
    password: requireEnv("DB_PASSWORD"),
    database: requireEnv("DB_NAME"),
    ssl: process.env.DB_SSL === "false" ? undefined : { minVersion: "TLSv1.2" },
    multipleStatements: true,
    connectTimeout: 20_000,
  };
}

/** TiDB Serverless can drop the first connect after idle: retry transient errors. */
export async function connectWithRetry(config = migrationDbConfig()): Promise<mysql.Connection> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await mysql.createConnection(config);
    } catch (e) {
      const code = String((e as { code?: string })?.code);
      if (attempt >= 3 || !["ETIMEDOUT", "ECONNREFUSED", "ECONNRESET", "PROTOCOL_CONNECTION_LOST"].includes(code)) throw e;
      console.warn(`⏳ Database connection failed (${code}); retrying (${attempt}/2)…`);
      await new Promise((r) => setTimeout(r, attempt * 5_000));
    }
  }
}

export function readMigrationFiles(): MigrationFile[] {
  return fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((filename) => {
      const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, filename), "utf8");
      return { filename, sql, checksum: crypto.createHash("sha256").update(sql).digest("hex") };
    });
}

export async function ensureLedger(conn: mysql.Connection): Promise<void> {
  await conn.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename VARCHAR(255) NOT NULL,
      checksum CHAR(64) DEFAULT NULL COMMENT 'SHA-256 of the file when applied',
      applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      execution_ms INT UNSIGNED DEFAULT NULL,
      baseline TINYINT(1) NOT NULL DEFAULT 0 COMMENT '1 = recorded as already applied, not run by the tool',
      PRIMARY KEY (filename)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
}

export async function migrationStatus(conn: mysql.Connection): Promise<MigrationStatus> {
  await ensureLedger(conn);
  const [rows] = await conn.query<mysql.RowDataPacket[]>(`SELECT filename, checksum FROM schema_migrations`);
  const applied = new Map(rows.map((r) => [String(r.filename), r.checksum ? String(r.checksum) : null]));
  const files = readMigrationFiles();
  return {
    applied: [...applied.keys()].sort(),
    pending: files.filter((f) => !applied.has(f.filename)),
    edited: files
      .filter((f) => applied.has(f.filename) && applied.get(f.filename) && applied.get(f.filename) !== f.checksum)
      .map((f) => f.filename),
  };
}

/** Runs each pending file in order; stops at the first error (that file is NOT recorded). */
export async function applyPending(
  conn: mysql.Connection,
  pending: MigrationFile[],
  log: (line: string) => void = console.log,
): Promise<void> {
  for (const file of pending) {
    log(`▶ Applying ${file.filename} …`);
    const started = Date.now();
    try {
      await conn.query(file.sql);
    } catch (e) {
      const err = e as { message?: string; sqlMessage?: string; code?: string };
      throw new Error(
        `${file.filename} failed (${err.code ?? "error"}): ${err.sqlMessage ?? err.message}\n` +
          "Nothing after it ran. Fix the file (it was not recorded as applied), then run npm run db:migrate again.",
      );
    }
    const ms = Date.now() - started;
    await conn.query(
      `INSERT INTO schema_migrations (filename, checksum, execution_ms) VALUES (?,?,?)
       ON DUPLICATE KEY UPDATE checksum = VALUES(checksum), execution_ms = VALUES(execution_ms)`,
      [file.filename, file.checksum, ms],
    );
    log(`✅ ${file.filename} (${ms} ms)`);
  }
}

async function confirm(question: string): Promise<boolean> {
  const { createInterface } = await import("node:readline/promises");
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await rl.question(`${question} (y/N): `)).trim().toLowerCase() === "y";
  } finally {
    rl.close();
  }
}

async function main() {
  const args = process.argv.slice(2);
  const mode = args.includes("--status") ? "status" : args.includes("--baseline") ? "baseline" : "apply";
  const dryRun = args.includes("--dry-run");
  const yes = args.includes("--yes") || args.includes("-y");

  const conn = await connectWithRetry();
  try {
    console.log(`🔍 ${process.env.DB_HOST} / ${process.env.DB_NAME}`);
    const status = await migrationStatus(conn);

    if (status.edited.length) {
      console.warn(
        `⚠️  Applied migrations edited after they ran (never edit applied files — add a new one):\n  ${status.edited.join("\n  ")}`,
      );
    }

    if (mode === "status") {
      console.log(`✅ Applied: ${status.applied.length}`);
      console.log(status.pending.length ? `⏳ Pending:\n  ${status.pending.map((f) => f.filename).join("\n  ")}` : "✅ Nothing pending.");
      return;
    }

    if (mode === "baseline") {
      if (!status.pending.length) {
        console.log("✅ Nothing to baseline: every file is already recorded.");
        return;
      }
      console.log(`📌 Will record ${status.pending.length} file(s) as ALREADY APPLIED without running them:`);
      status.pending.forEach((f) => console.log(`   ${f.filename}`));
      if (dryRun) return;
      if (!yes && !(await confirm("Only do this for migrations that really ran by hand. Continue?"))) {
        console.log("Cancelled.");
        return;
      }
      for (const f of status.pending) {
        await conn.query(
          `INSERT IGNORE INTO schema_migrations (filename, checksum, baseline) VALUES (?,?,1)`,
          [f.filename, f.checksum],
        );
      }
      console.log(`✅ Baseline recorded (${status.pending.length}).`);
      return;
    }

    if (!status.pending.length) {
      console.log(`✅ Database is up to date (${status.applied.length} migrations).`);
      return;
    }
    console.log(`⏳ Pending (${status.pending.length}):`);
    status.pending.forEach((f) => console.log(`   ${f.filename}`));
    if (dryRun) return;
    if (!yes && !(await confirm(`Apply ${status.pending.length} migration(s) to ${process.env.DB_NAME}?`))) {
      console.log("Cancelled.");
      return;
    }
    await applyPending(conn, status.pending);
    console.log("🎉 Done. Remember to update database/schema.sql to match.");
  } finally {
    await conn.end().catch(() => undefined);
  }
}

// Run only when executed directly (deploy-prod imports the helpers).
if (process.argv[1] && path.resolve(process.argv[1]).endsWith(path.join("scripts", "migrate.ts"))) {
  main().catch((e) => {
    console.error(`\n❌ ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  });
}
