import type { ReactNode } from "react";
import { ChevronRight, Menu, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type EventConsoleHeaderFrameProps = {
  title: ReactNode;
  /** Event name shown as a breadcrumb above the section title. */
  eventTitle?: string | null;
  badge?: ReactNode;
  subdomain?: string | null;
  subdomainLive?: boolean;
  actions?: ReactNode;
  /** e.g. unsaved-changes hint beside actions */
  status?: ReactNode;
  /** Mobile nav toggle — only on narrow layouts. */
  mobileMenu?: {
    open: boolean;
    onToggle: () => void;
  };
  className?: string;
  /** Sticky console chrome vs inline fallback. */
  sticky?: boolean;
};

/**
 * Single console header: title + status + subdomain + page actions + lang/theme.
 * Vista previa lives only in the event sidebar.
 */
export default function EventConsoleHeaderFrame({
  title,
  eventTitle,
  badge,
  subdomain,
  subdomainLive = false,
  actions,
  status,
  mobileMenu,
  className,
  sticky = false,
}: EventConsoleHeaderFrameProps) {
  // Subdomain chip removed while vanity subdomains are unreliable (EVENT_SUBDOMAIN_LINKS_ENABLED);
  // props are kept so callers don't change.
  void subdomain;
  void subdomainLive;

  return (
    <header
      className={cn(
        "flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between",
        sticky &&
          "sticky top-0 z-20 border-b border-border bg-background/95 px-4 py-3 backdrop-blur md:px-6",
        className,
      )}
    >
      <div className="min-w-0 flex flex-wrap items-center gap-x-2.5 gap-y-2">
        {mobileMenu ? (
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="h-9 w-9 shrink-0 lg:hidden"
            aria-label={mobileMenu.open ? "Close menu" : "Open menu"}
            onClick={mobileMenu.onToggle}
          >
            {mobileMenu.open ? (
              <X className="h-5 w-5" />
            ) : (
              <Menu className="h-5 w-5" />
            )}
          </Button>
        ) : null}
        <div className="min-w-0 max-w-full">
          {eventTitle ? (
            <p
              className="flex min-w-0 items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground"
              data-testid="console-breadcrumb"
            >
              <span className="truncate max-w-[16rem] sm:max-w-[28rem]" title={eventTitle}>
                {eventTitle}
              </span>
              <ChevronRight className="h-3 w-3 shrink-0" aria-hidden />
            </p>
          ) : null}
          <h1 className="text-lg md:text-xl font-bold tracking-tight truncate max-w-full leading-tight">
            {title}
          </h1>
        </div>
        {badge}
      </div>

      <div className="flex flex-wrap items-center gap-2 shrink-0 sm:justify-end">
        {status}
        {actions}
      </div>
    </header>
  );
}
