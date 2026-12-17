import { describe, expect, it } from "vitest";
import type { Pool } from "mysql2/promise";
import {
  buildRegistrationExport,
  buildRegistrationExportCatalog,
} from "../../server/registrationExport";
import { isShirtSizeRegistrationField } from "../../shared/registrationExport";

type Field = { id: number; field_key: string; label: string; field_type: string; is_active: number };

/** Fake pool answering the export's statements (event, fields, extras, count, rows, answers). */
function fakePool(opts: {
  fields: Field[];
  regs: Array<{ id: number; first: string; profileSize: string | null }>;
  answers: Array<{ registration_id: number; field_id: number; value_text: string }>;
}): Pool {
  return {
    query: async (sql: string) => {
      const q = sql.replace(/\s+/g, " ").trim();
      if (q.startsWith("SELECT id, title, slug FROM events")) {
        return [[{ id: 1, title: "Raíces del Sol", slug: "raices" }], []];
      }
      if (q.includes("FROM event_registration_fields")) return [opts.fields, []];
      if (q.includes("FROM event_extras")) return [[], []];
      if (q.startsWith("SELECT COUNT(*) AS cnt")) return [[{ cnt: opts.regs.length }], []];
      if (q.startsWith("SELECT r.id, r.registration_number")) {
        return [
          opts.regs.map((r) => ({
            id: r.id,
            registration_number: `REG-${r.id}`,
            status: "confirmed",
            athlete_first_name: r.first,
            athlete_last_name: "X",
            athlete_shirt_size: r.profileSize,
            category_name: "21K · Preventa",
            total_cents: 66731,
          })),
          [],
        ];
      }
      if (q.includes("FROM registration_field_values")) return [opts.answers, []];
      throw new Error(`Unmocked SQL: ${q.slice(0, 100)}`);
    },
  } as unknown as Pool;
}

const RAICES_FIELDS: Field[] = [
  { id: 10, field_key: "talla_playera", label: "Talla de playera", field_type: "select", is_active: 1 },
  { id: 11, field_key: "estado", label: "Estado", field_type: "text", is_active: 1 },
];

function csvTable(csv: string): string[][] {
  return csv.replace(/^\uFEFF/, "").trim().split(/\r?\n/).map((l) => l.split(","));
}

describe("isShirtSizeRegistrationField", () => {
  it.each([
    ["talla_playera", "Talla de playera", true],
    ["shirt_size", "Shirt size", true],
    ["custom_1", "Talla", true],
    ["jersey", "Jersey", true],
    ["camiseta", "Tamaño de camiseta", true],
    ["estado", "Estado", false],
    ["tallado", "Tallado de madera", false],
    ["telefono", "Teléfono", false],
  ])("%s / %s → %s", (field_key, label, expected) => {
    expect(isShirtSizeRegistrationField({ field_key, label })).toBe(expected);
  });
});

describe("registration export: one complete Talla column", () => {
  const regs = [
    { id: 1, first: "Ana", profileSize: null },
    { id: 2, first: "Beto", profileSize: "L" }, // profile set, but answered M for the event
    { id: 3, first: "Caro", profileSize: "S" }, // no event answer → profile fallback
    { id: 4, first: "Dani", profileSize: null }, // nothing anywhere → empty
  ];
  const answers = [
    { registration_id: 1, field_id: 10, value_text: "Dama Xs" },
    { registration_id: 2, field_id: 10, value_text: "Unisex M" },
    { registration_id: 1, field_id: 11, value_text: "Tabasco" },
  ];

  it("Talla uses the event answer first, then the profile; status renamed; no duplicate column", async () => {
    const pool = fakePool({ fields: RAICES_FIELDS, regs, answers });
    const cat = await buildRegistrationExportCatalog(pool, 1, "es");
    expect(cat?.shirt_size_field_id).toBe(10);
    const logistics = cat!.presets.find((p) => p.id === "logistics")!.column_ids;
    expect(logistics).toContain("core.shirt_size");
    expect(logistics).not.toContain("field.10"); // no second "Talla de playera" column
    expect(logistics).toContain("field.11");
    expect(cat!.presets.find((p) => p.id === "full")!.column_ids).not.toContain("field.10");

    const res = await buildRegistrationExport(pool, 1, { columns: logistics, statuses: ["confirmed"] }, "es");
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const [header, ...rows] = csvTable(res.csv);
    expect(header.filter((h) => h.includes("Talla"))).toEqual(["Talla"]);
    expect(header).toContain("Estatus de inscripción");
    expect(header).toContain("Estado"); // organizer's own question keeps its name
    const talla = header.indexOf("Talla");
    expect(rows.map((r) => r[talla])).toEqual(["Dama Xs", "Unisex M", "S", ""]);
  });

  it("a custom export that picks only Talla still loads the answers", async () => {
    const pool = fakePool({ fields: RAICES_FIELDS, regs, answers });
    const res = await buildRegistrationExport(pool, 1, { columns: ["core.first_name", "core.shirt_size"] }, "es");
    expect(res.ok && csvTable(res.csv).slice(1).map((r) => r[1])).toEqual(["Dama Xs", "Unisex M", "S", ""]);
  });

  it("the field column can still be exported explicitly (no breaking change)", async () => {
    const pool = fakePool({ fields: RAICES_FIELDS, regs, answers });
    const res = await buildRegistrationExport(pool, 1, { columns: ["field.10"] }, "es");
    expect(res.ok && csvTable(res.csv)[0]).toEqual(["Talla de playera"]);
  });

  it("event without a shirt question: Talla is the profile size, exactly as before", async () => {
    const pool = fakePool({ fields: [RAICES_FIELDS[1]], regs, answers: [] });
    const cat = await buildRegistrationExportCatalog(pool, 1, "en");
    expect(cat?.shirt_size_field_id).toBeNull();
    const res = await buildRegistrationExport(pool, 1, { columns: ["core.shirt_size", "core.status"] }, "en");
    const [header, ...rows] = csvTable(res.ok ? res.csv : "");
    expect(header).toEqual(["Shirt size", "Registration status"]);
    expect(rows.map((r) => r[0])).toEqual(["", "L", "S", ""]);
  });

  it("an inactive shirt question is ignored", async () => {
    const pool = fakePool({
      fields: [{ ...RAICES_FIELDS[0], is_active: 0 }],
      regs,
      answers,
    });
    const cat = await buildRegistrationExportCatalog(pool, 1, "es");
    expect(cat?.shirt_size_field_id).toBeNull();
  });
});
