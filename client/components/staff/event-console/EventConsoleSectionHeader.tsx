import type { ReactNode } from "react";
import EventConsoleHeaderFrame from "@/components/staff/event-console/EventConsoleHeaderFrame";
import { useEventConsole } from "@/components/staff/event-console/EventConsoleContext";
import {
  EventConsoleChromePortal,
  useEventConsoleChromeHost,
} from "@/components/staff/event-console/EventConsoleChromeContext";

export type EventConsoleSectionHeaderProps = {
  title: ReactNode;
  badge?: ReactNode;
  /** Vanity host label without domain, e.g. `endgame`. */
  subdomain?: string | null;
  /** When true, chip opens the public vanity URL. */
  subdomainLive?: boolean;
  actions?: ReactNode;
  status?: ReactNode;
  className?: string;
  /** Show the event name above the title (default true inside the console). */
  showEventBreadcrumb?: boolean;
};

/**
 * Reusable console header: title + status + subdomain + actions + lang/theme.
 * Inside the event console layout it portals into the sticky top slot.
 * Vista previa stays in the sidebar only.
 */
export default function EventConsoleSectionHeader({
  title,
  badge,
  subdomain,
  subdomainLive = false,
  actions,
  status,
  className,
  showEventBreadcrumb = true,
}: EventConsoleSectionHeaderProps) {
  const host = useEventConsoleChromeHost();
  const consoleCtx = useEventConsole();
  // Breadcrumb: which event this section belongs to (the sidebar is hidden on phones).
  const eventTitle = showEventBreadcrumb ? (consoleCtx?.eventTitle ?? null) : null;

  const frame = (
    <EventConsoleHeaderFrame
      sticky={Boolean(host)}
      title={title}
      eventTitle={eventTitle}
      // In the console the sidebar card already shows the status on desktop.
      badge={badge && host ? <span className="lg:hidden">{badge}</span> : badge}
      subdomain={subdomain}
      subdomainLive={subdomainLive}
      actions={actions}
      status={status}
      mobileMenu={host?.mobileMenu}
      className={className}
    />
  );

  // Inside console layout: wait for the sticky host node, then portal.
  if (host) {
    if (!host.hostEl) return null;
    return <EventConsoleChromePortal>{frame}</EventConsoleChromePortal>;
  }

  return frame;
}
