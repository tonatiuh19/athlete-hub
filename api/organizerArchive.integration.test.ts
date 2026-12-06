/**
 * HTTP: organizer archive / restore / suspension enforcement.
 * A scripted fake pool answers by SQL pattern and records every write.
 */
import { afterEach, describe, expect, it } from "vitest";
import request from "supertest";
import type { Pool } from "mysql2/promise";

type Call = { sql: string; params: unknown[] };
type Org = { id: number; name: string; status: string; deleted_at: Date | null };

interface World {
  org: Org | null;
  upcomingWithRegs: { id: number; title: string; start_date: string; confirmed: number }[];
  archiveInfo: unknown;
}

async function mount(world: World, actor: "admin" | null = "admin") {
  const hooks = await import("./testHooks");
  const { createServer } = await import("./index");
  hooks.resetTestEnvironment();
  const calls: Call[] = [];
  let txOpen = false;

  const answer = async (rawSql: string, params: unknown[] = []) => {
    const sql = String(rawSql).replace(/\s+/g, " ").trim();
    calls.push({ sql, params });
    const org = world.org;
    if (/^UPDATE organizers SET deleted_at = NOW\(\)/.test(sql)) {
      if (!org || org.deleted_at) return [{ affectedRows: 0 }, []];
      org.deleted_at = new Date();
      return [{ affectedRows: 1 }, []];
    }
    if (/^UPDATE organizers SET deleted_at = NULL, status = \?/.test(sql)) {
      if (org) {
        org.deleted_at = null;
        org.status = String(params[0]);
      }
      return [{ affectedRows: 1 }, []];
    }
    if (/^UPDATE organizers SET/.test(sql)) {
      const statusIdx = sql.split("SET ")[1].split(",").findIndex((p) => p.trim().startsWith("status"));
      if (org && statusIdx >= 0) org.status = String(params[statusIdx]);
      return [{ affectedRows: 1 }, []];
    }
    if (/^(UPDATE|INSERT|DELETE)/.test(sql)) {
      if (/organizer_settings/.test(sql) && /^INSERT/.test(sql)) world.archiveInfo = params[1];
      if (/organizer_settings/.test(sql) && /^DELETE/.test(sql)) world.archiveInfo = null;
      return [{ affectedRows: 1, insertId: 1 }, []];
    }
    if (/FROM organizers WHERE id = \? AND deleted_at IS NULL/.test(sql)) {
      return [[org && !org.deleted_at ? org : undefined].filter(Boolean), []];
    }
    if (/FROM organizers WHERE id = \? AND deleted_at IS NOT NULL/.test(sql)) {
      return [[org && org.deleted_at ? org : undefined].filter(Boolean), []];
    }
    if (/SELECT status, deleted_at FROM organizers WHERE id = \?/.test(sql)) {
      return [[org].filter(Boolean), []];
    }
    if (/setting_key = 'archive_info'/.test(sql)) {
      return [world.archiveInfo ? [{ setting_value: world.archiveInfo }] : [], []];
    }
    if (/GROUP BY e.id, e.title, e.start_date/.test(sql)) return [world.upcomingWithRegs, []];
    if (/AS upcoming_published/.test(sql)) {
      return [[{ upcoming_published: 2, drafts: 1, past: 4, members: 3, confirmed_total: 57 }], []];
    }
    if (/FROM organizer_members om\s+JOIN organizers o/.test(sql) || /o.status AS organizer_status/.test(sql)) {
      return [org ? [{ id: 70, first_name: "Ana", preferred_language: "es", organizer_id: org.id, organizer_name: org.name, organizer_status: org.status, organizer_deleted_at: org.deleted_at }] : [], []];
    }
    if (/FROM admins/.test(sql)) return [[], []];
    if (/FROM organizer_members om/.test(sql)) {
      return [[{ id: 70, email: "ana@org.mx", first_name: "Ana", last_name: "R", role: "owner", organizer_id: 9, preferred_language: "es", preferred_theme: "system", last_login_at: null }], []];
    }
    if (/SELECT o.id, o.name/.test(sql)) return [[{ ...(org ?? {}), event_count: 1, member_count: 1 }], []];
    if (/COUNT\(\*\) AS total/.test(sql)) return [[{ total: 0 }], []];
    return [[], []];
  };

  const conn = {
    query: answer,
    beginTransaction: async () => void (txOpen = true),
    commit: async () => void (txOpen = false),
    rollback: async () => void (txOpen = false),
    release: () => {},
  };
  const pool = { query: answer, execute: answer, getConnection: async () => conn };
  hooks.setTestPool(pool as unknown as Pool);
  if (actor) hooks.setTestAuthBypass({ actor, id: 1, email: "admin@test.local", jti: "admin-jti" });
  const writes = () => calls.filter((c) => /^(UPDATE|INSERT|DELETE)/.test(c.sql));
  return { app: createServer(), calls, writes, txOpen: () => txOpen };
}

const AUTH = { Authorization: "Bearer test" };
const world = (over: Partial<World> = {}): World => ({
  org: { id: 9, name: "Club Ñandú Running", status: "active", deleted_at: null },
  upcomingWithRegs: [],
  archiveInfo: null,
  ...over,
});

afterEach(async () => {
  (await import("./testHooks")).resetTestEnvironment();
});

describe("archive impact", () => {
  it("returns counts and blocked=false when no upcoming confirmed registrations", async () => {
    const { app } = await mount(world());
    const res = await request(app).get("/api/admin/organizers/9/archive-impact").set(AUTH);
    expect(res.status).toBe(200);
    expect(res.body.impact).toMatchObject({
      blocked: false,
      upcomingPublishedEvents: 2,
      draftEvents: 1,
      pastEvents: 4,
      activeMembers: 3,
      totalConfirmedRegistrations: 57,
    });
  });

  it.each(["abc", "0", "-3", "1.5"])("rejects id %s", async (id) => {
    const { app } = await mount(world());
    expect((await request(app).get(`/api/admin/organizers/${id}/archive-impact`).set(AUTH)).status).toBe(400);
  });

  it("404 for unknown / archived organizer", async () => {
    const { app } = await mount(world({ org: null }));
    expect((await request(app).get("/api/admin/organizers/9/archive-impact").set(AUTH)).status).toBe(404);
  });
});

describe("POST archive", () => {
  it("requires the typed name (accent/case-insensitive) — mismatch writes nothing", async () => {
    const { app, writes } = await mount(world());
    const res = await request(app).post("/api/admin/organizers/9/archive").set(AUTH).send({ confirm_name: "Club Nandu" });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("archive_confirmation_mismatch");
    const missing = await request(app).post("/api/admin/organizers/9/archive").set(AUTH).send({});
    expect(missing.status).toBe(400);
    expect(writes()).toHaveLength(0);
  });

  it("is refused (409) while athletes hold upcoming spots — nothing written", async () => {
    const { app, writes } = await mount(
      world({ upcomingWithRegs: [{ id: 5, title: "Medio maratón", start_date: "2026-12-01", confirmed: 12 }] }),
    );
    const res = await request(app)
      .post("/api/admin/organizers/9/archive")
      .set(AUTH)
      .send({ confirm_name: "club ñandu running" });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("archive_blocked");
    expect(res.body.impact.eventsWithRegistrations[0]).toMatchObject({ title: "Medio maratón", confirmed: 12 });
    expect(writes()).toHaveLength(0);
  });

  it("archives in one transaction: soft delete + archive info + sessions revoked", async () => {
    const w = world({ org: { id: 9, name: "Club Ñandú Running", status: "suspended", deleted_at: null } });
    const { app, writes, txOpen } = await mount(w);
    const res = await request(app)
      .post("/api/admin/organizers/9/archive")
      .set(AUTH)
      .send({ confirm_name: "  CLUB ÑANDÚ   running " });
    expect(res.status).toBe(200);
    expect(w.org?.deleted_at).toBeInstanceOf(Date);
    const sqls = writes().map((c) => c.sql);
    expect(sqls.some((s) => s.startsWith("UPDATE organizers SET deleted_at = NOW()"))).toBe(true);
    expect(sqls.some((s) => /INSERT INTO organizer_settings/.test(s))).toBe(true);
    expect(sqls.some((s) => /UPDATE organizer_sessions s JOIN organizer_members/.test(s))).toBe(true);
    expect(JSON.parse(String(w.archiveInfo))).toMatchObject({ previous_status: "suspended", archived_by_admin_id: 1 });
    expect(txOpen()).toBe(false);
  });

  it("second archive → 404 (already hidden), and organizer endpoints are admin-only", async () => {
    const { app } = await mount(world({ org: { id: 9, name: "X", status: "active", deleted_at: new Date() } }));
    expect((await request(app).post("/api/admin/organizers/9/archive").set(AUTH).send({ confirm_name: "X" })).status).toBe(404);
    const anon = await mount(world(), null);
    expect((await request(anon.app).post("/api/admin/organizers/9/archive").send({ confirm_name: "X" })).status).toBe(401);
  });
});

describe("POST restore", () => {
  it("restores the previous status and clears archive info", async () => {
    const w = world({
      org: { id: 9, name: "X", status: "active", deleted_at: new Date() },
      archiveInfo: JSON.stringify({ previous_status: "suspended" }),
    });
    const { app } = await mount(w);
    const res = await request(app).post("/api/admin/organizers/9/restore").set(AUTH);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("suspended");
    expect(w.org).toMatchObject({ deleted_at: null, status: "suspended" });
    expect(w.archiveInfo).toBeNull();
  });

  it.each([null, "not json", JSON.stringify({ previous_status: "hacker" })])(
    "falls back to active when archive info is %s",
    async (info) => {
      const w = world({ org: { id: 9, name: "X", status: "inactive", deleted_at: new Date() }, archiveInfo: info });
      const { app } = await mount(w);
      const res = await request(app).post("/api/admin/organizers/9/restore").set(AUTH);
      expect(res.body.status).toBe("active");
    },
  );

  it("404 when the organizer isn't archived", async () => {
    const { app } = await mount(world());
    expect((await request(app).post("/api/admin/organizers/9/restore").set(AUTH)).status).toBe(404);
  });
});

describe("suspension via PATCH", () => {
  it.each(["suspended", "inactive"])("status=%s revokes all team sessions", async (status) => {
    const { app, writes } = await mount(world());
    const res = await request(app).patch("/api/admin/organizers/9").set(AUTH).send({ status });
    expect(res.status).toBe(200);
    expect(writes().some((c) => /UPDATE organizer_sessions s JOIN organizer_members/.test(c.sql))).toBe(true);
  });

  it("reactivating does not touch sessions", async () => {
    const { app, writes } = await mount(world({ org: { id: 9, name: "X", status: "suspended", deleted_at: null } }));
    await request(app).patch("/api/admin/organizers/9").set(AUTH).send({ status: "active" });
    expect(writes().some((c) => /organizer_sessions/.test(c.sql))).toBe(false);
  });
});

describe("login is blocked for locked organizations", () => {
  it.each([
    [{ status: "suspended", deleted_at: null }, "organizer_suspended"],
    [{ status: "active", deleted_at: new Date() }, "organizer_archived"],
  ])("organizer request-otp %j → 403 %s, no OTP created", async (state, code) => {
    const w = world({ org: { id: 9, name: "X", ...state } as Org });
    const { app, writes } = await mount(w, null);
    const res = await request(app).post("/api/auth/organizer/request-otp").send({ email: "ana@org.mx" });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe(code);
    expect(writes()).toHaveLength(0);
  });

  it("staff verify-otp refuses before consuming the code", async () => {
    const w = world({ org: { id: 9, name: "X", status: "inactive", deleted_at: null } });
    const { app, writes } = await mount(w, null);
    const res = await request(app).post("/api/auth/staff/verify-otp").send({ email: "ana@org.mx", code: "123456" });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("organizer_suspended");
    expect(writes()).toHaveLength(0);
  });

  it("active organizations are not affected", async () => {
    const { app } = await mount(world(), null);
    const res = await request(app).post("/api/auth/organizer/request-otp").send({ email: "ana@org.mx" });
    expect(res.status).not.toBe(403);
  });
});

describe("public visibility", () => {
  it("marketplace, detail and suggest queries exclude locked/archived organizers", async () => {
    const { app, calls } = await mount(world(), null);
    await request(app).get("/api/events");
    await request(app).get("/api/events/some-slug");
    await request(app).get("/api/search/suggest").query({ q: "maraton" });
    const pred = "deleted_at IS NULL AND o.status NOT IN ('suspended','inactive')";
    const list = calls.find((c) => /FROM events e/.test(c.sql) && /ORDER BY/.test(c.sql) && /LIMIT \? OFFSET \?/.test(c.sql));
    expect(list?.sql).toContain(pred);
    const detail = calls.find((c) => /WHERE e.slug = \? AND e.status IN \('published','completed'\)/.test(c.sql));
    expect(detail?.sql).toContain(pred);
    const suggest = calls.filter((c) => /FROM events e/.test(c.sql) && /e.visibility = 'public'/.test(c.sql) && /LIMIT 40|LIMIT 50/.test(c.sql));
    expect(suggest.length).toBeGreaterThan(0);
    suggest.forEach((c) => expect(c.sql).toContain("ov.status NOT IN ('suspended','inactive')"));
  });
});

describe("archived list filter", () => {
  it("status=archived lists soft-deleted organizers", async () => {
    const { app, calls } = await mount(world());
    await request(app).get("/api/admin/organizers").query({ status: "archived", page: 1, limit: 20 }).set(AUTH);
    const q = calls.find((c) => /FROM organizers o WHERE o.deleted_at IS NOT NULL/.test(c.sql));
    expect(q).toBeTruthy();
  });
});
