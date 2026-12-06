/** Public marketplace slug from URL — ignores staff console paths like /staff/events/new. */
export function resolvePublicEventSlugFromPathname(pathname: string): string | null {
  const pathMatch = pathname.match(/^\/events\/([^/]+)(?:\/|$)/);
  if (!pathMatch?.[1]) return null;
  const slug = pathMatch[1];
  // Not event slugs: /events/browse, /events/register, /events/sim/:token
  // (the simulation page hydrates its own event; fetching "sim" 404'd and
  // wiped it, leaving every simulation register button disabled).
  if (slug === "browse" || slug === "register" || slug === "sim") return null;
  return slug;
}
