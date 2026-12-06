/**
 * HTTP: language/theme preference endpoints validate strictly (400 instead of silent coercion)
 * and only ever write normalized values.
 */
import { afterEach, describe, expect, it } from "vitest";
import request from "supertest";
import type { Pool } from "mysql2/promise";

type Call = { sql: string; params: unknown[] };

async function mount(actor: "athlete" | "organizer" | "admin") {
  const hooks = await import("./testHooks");
  const { createServer } = await import("./index");
  hooks.resetTestEnvironment();
  const calls: Call[] = [];
  const row = {
    id: 7,
    email: "x@test.local",
    first_name: "Ana",
    last_name: "Ruiz",
    role: actor === "admin" ? "super_admin" : "owner",
    organizer_id: 3,
    preferred_language: "en",
    preferred_theme: "dark",
    created_at: new Date().toISOString(),
  };
  const pool = {
    query: async (sql: string, params: unknown[] = []) => {
      calls.push({ sql: String(sql), params });
      if (/^\s*UPDATE/i.test(String(sql))) return [{ affectedRows: 1 }, []];
      return [[row], []];
    },
    execute: async (sql: string, params: unknown[] = []) => {
      calls.push({ sql: String(sql), params });
      return [[row], []];
    },
    getConnection: async () => ({ ...pool, release() {}, beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {} }),
  };
  hooks.setTestPool(pool as unknown as Pool);
  hooks.setTestAuthBypass({
    actor,
    id: 7,
    email: "x@test.local",
    jti: "prefs-jti",
    ...(actor === "organizer" ? { organizerId: 3 } : {}),
  });
  const updates = () => calls.filter((c) => /^\s*UPDATE/i.test(c.sql));
  return { app: createServer(), updates };
}

afterEach(async () => {
  const hooks = await import("./testHooks");
  hooks.resetTestEnvironment();
});

const AUTH = { Authorization: "Bearer test" };

describe("PATCH /api/athlete/preferences", () => {
  it.each([
    [{}, "preferred_language_or_theme_required"],
    [{ preferred_language: "fr" }, "preferred_language_invalid"],
    [{ preferred_language: "en-US" }, "preferred_language_invalid"],
    [{ preferred_language: 5 }, "preferred_language_invalid"],
    [{ preferred_theme: "neon" }, "preferred_theme_invalid"],
    [{ preferred_language: "es", preferred_theme: "" }, "preferred_theme_invalid"],
  ])("rejects %j with 400 and writes nothing", async (body, code) => {
    const { app, updates } = await mount("athlete");
    const res = await request(app).patch("/api/athlete/preferences").set(AUTH).send(body);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe(code);
    expect(res.body.error).toBeTruthy();
    expect(res.body.error).not.toBe(code); // localized message, not the raw code
    expect(updates()).toHaveLength(0);
  });

  it("saves normalized values", async () => {
    const { app, updates } = await mount("athlete");
    const res = await request(app)
      .patch("/api/athlete/preferences")
      .set(AUTH)
      .send({ preferred_language: " EN ", preferred_theme: "Dark" });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true, preferred_language: "en", preferred_theme: "dark" });
    expect(updates()).toHaveLength(1);
    expect(updates()[0].params).toEqual(["en", "dark", "7"]);
  });

  it("theme-only update leaves language untouched", async () => {
    const { app, updates } = await mount("athlete");
    const res = await request(app).patch("/api/athlete/preferences").set(AUTH).send({ preferred_theme: "system" });
    expect(res.status).toBe(200);
    expect(res.body.preferred_language).toBeUndefined();
    expect(updates()[0].sql).not.toContain("preferred_language");
  });
});

describe("PATCH /api/auth/{organizer,admin}/me (staff preferences)", () => {
  it.each(["organizer", "admin"] as const)("%s: invalid theme/language → 400, nothing written", async (actor) => {
    const { app, updates } = await mount(actor);
    const bad1 = await request(app).patch(`/api/auth/${actor}/me`).set(AUTH).send({ preferred_theme: "blue" });
    const bad2 = await request(app).patch(`/api/auth/${actor}/me`).set(AUTH).send({ preferred_language: "de" });
    expect(bad1.status).toBe(400);
    expect(bad1.body.code).toBe("preferred_theme_invalid");
    expect(bad2.status).toBe(400);
    expect(bad2.body.code).toBe("preferred_language_invalid");
    expect(updates()).toHaveLength(0);
  });

  it.each(["organizer", "admin"] as const)("%s: valid values are saved normalized", async (actor) => {
    const { app, updates } = await mount(actor);
    const res = await request(app).patch(`/api/auth/${actor}/me`).set(AUTH).send({ preferred_theme: "LIGHT" });
    expect(res.status).toBe(200);
    const u = updates()[0];
    expect(u.sql).toContain("preferred_theme = ?");
    expect(u.params[0]).toBe("light");
  });
});
