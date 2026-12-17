import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import es from "../../client/i18n/locales/es.json";
import en from "../../client/i18n/locales/en.json";

const ROOT = join(__dirname, "../..");

function flatten(obj: unknown, prefix = "", out = new Set<string>()): Set<string> {
  if (obj && typeof obj === "object" && !Array.isArray(obj)) {
    for (const [k, v] of Object.entries(obj)) flatten(v, prefix ? `${prefix}.${k}` : k, out);
  } else {
    out.add(prefix);
  }
  return out;
}

function walk(dir: string, files: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, files);
    else if (/\.(tsx?|jsx?)$/.test(name)) files.push(p);
  }
  return files;
}

const esKeys = flatten(es);
const enKeys = flatten(en);
// Plural forms live as key_one / key_other; t("key", { count }) resolves them.
const has = (keys: Set<string>, k: string) =>
  keys.has(k) || keys.has(`${k}_one`) || keys.has(`${k}_other`);

describe("i18n locales", () => {
  it("es and en have the same keys", () => {
    expect([...esKeys].filter((k) => !enKeys.has(k))).toEqual([]);
    expect([...enKeys].filter((k) => !esKeys.has(k))).toEqual([]);
  });

  it("every literal t() key used in client/ exists in both locales", () => {
    const missing: string[] = [];
    const rx = /\bt\(\s*["']([a-zA-Z][\w-]*(?:\.[\w-]+)+)["']/g;
    for (const file of walk(join(ROOT, "client"))) {
      const src = readFileSync(file, "utf8");
      for (const m of src.matchAll(rx)) {
        const key = m[1];
        if (!has(esKeys, key) || !has(enKeys, key)) {
          const line = src.slice(0, m.index).split("\n").length;
          missing.push(`${relative(ROOT, file)}:${line} ${key}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });
});
