import { logger } from "@/utils/logger";

const RELOAD_KEY = "triboo:chunk-reload-at";
const RELOAD_WINDOW_MS = 30_000;

/** True for the errors a stale tab throws after a deploy removed its old asset hashes. */
export function isChunkLoadError(error: unknown): boolean {
  const msg = error instanceof Error ? `${error.name} ${error.message}` : String(error ?? "");
  return /ChunkLoadError|Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS/i.test(
    msg,
  );
}

/**
 * Reload once to pick up the new deploy. Guarded so a genuinely broken chunk can't loop:
 * returns false when we already reloaded in the last 30s.
 */
let reloadedThisPage = false;

export function reloadForStaleChunk(): boolean {
  if (reloadedThisPage) return false;
  try {
    const last = Number(sessionStorage.getItem(RELOAD_KEY) ?? 0);
    if (Date.now() - last < RELOAD_WINDOW_MS) return false;
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  } catch {
    // Storage blocked (private mode): no cross-reload guard, so never auto-reload here —
    // a genuinely broken chunk would loop. The error card's "Recargar" stays available.
    return false;
  }
  reloadedThisPage = true;
  logger.warn("[chunk] stale asset after deploy — reloading");
  window.location.reload();
  return true;
}

/** Vite fires `vite:preloadError` when a lazy route's chunk 404s. */
export function installChunkReloadHandler(): void {
  if (typeof window === "undefined") return;
  window.addEventListener("vite:preloadError", (event) => {
    if (reloadForStaleChunk()) event.preventDefault();
  });
}
