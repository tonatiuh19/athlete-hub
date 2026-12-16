import type { TFunction } from "i18next";

/**
 * Staff category save errors → user-facing text. Festival-tier validation errors from the API
 * ("price_tier_overlap: "A" and "B" (group X) …") are localised with the tier names; i18n keys
 * are translated; anything else (server message) is shown as-is.
 */
export function formatStaffCategoryError(raw: string | null | undefined, t: TFunction): string | null {
  if (!raw) return null;
  const quoted = [...raw.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  if (raw.startsWith("price_tier_overlap")) {
    return t("staffPortal.eventEdit.tierErrorOverlap", { a: quoted[0] ?? "", b: quoted[1] ?? "" });
  }
  if (raw.startsWith("price_tier_missing_window")) {
    return t("staffPortal.eventEdit.tierErrorMissingWindow", { tier: quoted[0] ?? "" });
  }
  if (/^[a-zA-Z]+(\.[a-zA-Z0-9_]+)+$/.test(raw)) return t(raw);
  return raw;
}
