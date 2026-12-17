import { useTranslation } from "react-i18next";
import { format } from "date-fns";
import { ExternalLink } from "lucide-react";
import EventConsoleVistaPreviaButton from "@/components/staff/event-console/EventConsoleVistaPreviaButton";
import { daysUntilEvent } from "@/utils/eventOverview";
import { getDateFnsLocale } from "@/utils/dateLocale";
import { cn } from "@/lib/utils";
import { EventConsoleIdentityCardSkeleton } from "./EventOverviewSkeleton";
import { eventSubdomainUrl } from "@/utils/eventPublicLinks";

export interface ConsoleIdentityEvent {
  title?: string | null;
  status?: string | null;
  start_date?: string | null;
  location_city?: string | null;
  hero_image_url?: string | null;
  subdomain?: string | null;
}

const DOT: Record<string, string> = {
  published: "bg-success",
  completed: "bg-success",
  pending_approval: "bg-primary",
  draft: "bg-white/60",
  cancelled: "bg-destructive",
};

/** Sidebar top: event cover with title, date · city, live status, countdown, preview + public link. */
export default function EventConsoleIdentityCard({ event }: { event?: ConsoleIdentityEvent | null }) {
  const { t, i18n } = useTranslation();
  const dateLocale = getDateFnsLocale(i18n.language);
  const status = event?.status ?? null;
  const live = status === "published" || status === "completed";
  const publicUrl = live ? eventSubdomainUrl(event?.subdomain) : null;
  const days = daysUntilEvent(event?.start_date ?? null);
  const meta = [
    event?.start_date ? format(new Date(event.start_date), "EEE d MMM", { locale: dateLocale }) : null,
    event?.location_city,
  ]
    .filter(Boolean)
    .join(" · ");

  if (!event?.title) return <EventConsoleIdentityCardSkeleton />;

  return (
    <div
      className="group relative isolate overflow-hidden rounded-2xl bg-triboo-black text-white shadow-sm ring-1 ring-white/5"
      data-testid="console-identity-card"
    >
      {event?.hero_image_url ? (
        <img
          src={event.hero_image_url}
          alt=""
          aria-hidden
          loading="lazy"
          className="absolute inset-0 -z-10 h-full w-full object-cover opacity-55 transition-transform duration-700 group-hover:scale-105"
        />
      ) : (
        <div className="absolute inset-0 -z-10 bg-triboo-gradient opacity-30" aria-hidden />
      )}
      <div className="absolute inset-0 -z-10 bg-gradient-to-t from-triboo-black via-triboo-black/80 to-triboo-black/10" aria-hidden />

      <div className="space-y-2 p-3.5 pt-10">
        <div className="flex items-center justify-between gap-2">
          {status ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-semibold backdrop-blur first-letter:uppercase">
              <span className="relative flex h-2 w-2">
                {live ? <span className={cn("absolute inline-flex h-full w-full animate-ping rounded-full opacity-60", DOT[status])} /> : null}
                <span className={cn("relative inline-flex h-2 w-2 rounded-full", DOT[status] ?? "bg-white/60")} />
              </span>
              {t(`staffPortal.status.${status}`, { defaultValue: status.replace(/_/g, " ") })}
            </span>
          ) : (
            <span />
          )}
          {days != null && days >= 0 ? (
            <span className="rounded-full bg-primary px-2 py-0.5 text-[11px] font-bold tabular-nums text-primary-foreground" data-testid="console-identity-countdown">
              {days === 0 ? t("staffPortal.eventOverview.today") : t("staffPortal.eventConsole.identity.days", { count: days })}
            </span>
          ) : null}
        </div>

        <h2 className="line-clamp-2 text-[15px] font-extrabold leading-snug tracking-tight" title={event?.title ?? undefined}>
          {event?.title ?? t("staffPortal.eventConsole.loadingTitle")}
        </h2>
        {meta ? <p className="truncate text-xs text-white/70 first-letter:uppercase">{meta}</p> : null}

        <div className="flex items-center gap-1.5 pt-1">
          <EventConsoleVistaPreviaButton
            variant="ghost"
            size="sm"
            className="h-8 flex-1 justify-center rounded-lg bg-white/10 text-white hover:bg-white/20 hover:text-white"
          />
          {publicUrl ? (
            <a
              href={publicUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={t("staffPortal.eventConsole.identity.openPublic")}
              title={publicUrl}
              className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-white/10 transition-colors hover:bg-white/20"
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          ) : null}
        </div>
      </div>
    </div>
  );
}
