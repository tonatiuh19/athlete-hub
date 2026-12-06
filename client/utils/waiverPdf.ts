import type { EventWaiverPublic } from "@shared/api";

/**
 * Source pdf.js can load for a waiver. Saved waivers go through the
 * same-origin proxy (the CDN has no CORS); local drafts in the staff editor
 * use their blob/data URL. `null` → caller falls back to an external link.
 */
export function waiverPdfSrc(
  waiver: Pick<EventWaiverPublic, "id" | "pdf_url">,
): string | null {
  const url = waiver.pdf_url?.trim();
  if (!url) return null;
  if (url.startsWith("blob:") || url.startsWith("data:")) return url;
  if (Number.isInteger(waiver.id) && waiver.id > 0) {
    return `/api/waivers/${waiver.id}/pdf`;
  }
  return null;
}
