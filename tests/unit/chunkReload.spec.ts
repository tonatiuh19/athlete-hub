import { describe, expect, it } from "vitest";
import { isChunkLoadError } from "@/utils/chunkReload";
import { fallbackShellHtml, fallbackSeoMeta } from "../../server/seoPages";

describe("isChunkLoadError", () => {
  it("detects stale-deploy chunk failures across browsers", () => {
    expect(isChunkLoadError(new TypeError("Failed to fetch dynamically imported module: /assets/x.js"))).toBe(true);
    expect(isChunkLoadError(new TypeError("Importing a module script failed."))).toBe(true);
    expect(isChunkLoadError(new Error("error loading dynamically imported module"))).toBe(true);
  });
  it("ignores ordinary render errors", () => {
    expect(isChunkLoadError(new Error("Cannot read properties of undefined"))).toBe(false);
  });
});

describe("page fallbacks never return JSON", () => {
  it("shell is HTML and localized", () => {
    expect(fallbackShellHtml("es")).toMatch(/^<!DOCTYPE html>/);
    expect(fallbackShellHtml("es")).toContain("Reintentar");
    expect(fallbackShellHtml("en")).toContain("Retry");
  });
  it("fallback meta is indexable-neutral for the path", () => {
    expect(fallbackSeoMeta("/events/foo/", "es").path).toBe("/events/foo");
  });
});

describe("fallback shell retry policy", () => {
  it("auto-retries (capped) only for server errors", () => {
    expect(fallbackShellHtml("es")).toContain("triboo:shell-retry");
    const client = fallbackShellHtml("es", { autoRetry: false });
    expect(client).not.toContain("location.reload");
    expect(client).toContain("No pudimos abrir esta página.");
  });
});
