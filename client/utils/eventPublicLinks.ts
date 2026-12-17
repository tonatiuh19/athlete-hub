/**
 * Vanity event subdomains (`<sub>.triboosport.com`) are not reliable yet, so the staff
 * console hides every link built from them: top-bar chip, sidebar "open public page",
 * Resumen "Copiar link del evento" and the link in the social post. Flip to true to restore.
 */
export const EVENT_SUBDOMAIN_LINKS_ENABLED = false;

/** Public URL from the event subdomain, or null while subdomain links are disabled. */
export function eventSubdomainUrl(subdomain?: string | null): string | null {
  if (!EVENT_SUBDOMAIN_LINKS_ENABLED || !subdomain) return null;
  return `https://${subdomain}.triboosport.com`;
}
