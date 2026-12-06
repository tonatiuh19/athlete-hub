import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Sparkles, Timer } from "lucide-react";
import type { EventListItem } from "@shared/api";
import EventCardImage from "@/components/events/EventCardImage";
import { formatEventDate, formatMoneyCents } from "@/utils/eventFormat";
import { getNumberLocale } from "@/utils/dateLocale";
import { cn } from "@/lib/utils";

/** Registration closing within this many days earns the "Cierran pronto" badge. */
export const CLOSING_SOON_DAYS = 7;

export function isClosingSoon(event: EventListItem, now = Date.now()): boolean {
  if (!event.registration_closes_at) return false;
  const ms = new Date(event.registration_closes_at).getTime() - now;
  return ms > 0 && ms <= CLOSING_SOON_DAYS * 86_400_000;
}

interface EventTileCardProps {
  event: EventListItem;
  /** Highlighted (e.g. map pin hover). */
  selected?: boolean;
  onPreview?: () => void;
  className?: string;
}

/**
 * Airbnb-style image-first event card: rounded 4:3 image with one badge, then three short
 * lines (title · date & city · price). No borders; the image lifts on hover.
 */
export default function EventTileCard({ event, selected, onPreview, className }: EventTileCardProps) {
  const { t, i18n } = useTranslation();
  const numLocale = getNumberLocale(i18n.language);
  const closing = isClosingSoon(event);
  const place = [event.location_city, event.location_state].filter(Boolean).join(", ");

  return (
    <Link
      to={`/events/${event.slug}`}
      onMouseEnter={onPreview}
      onFocus={onPreview}
      className={cn("group block w-full min-w-0 rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-primary", className)}
    >
      <div
        className={cn(
          "relative aspect-[4/3] overflow-hidden rounded-2xl bg-muted shadow-sm transition-all duration-300 group-hover:-translate-y-1 group-hover:shadow-xl",
          selected && "ring-2 ring-primary",
        )}
      >
        <EventCardImage
          src={event.hero_image_url}
          sportSlug={event.sport_slug}
          sportName={event.sport_name}
          displaySize="card"
          className="h-full w-full"
          imgClassName="transition-transform duration-700 ease-out group-hover:scale-[1.04]"
        />
        {closing ? (
          <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-background/95 px-2.5 py-1 text-[11px] font-bold text-destructive shadow-sm">
            <Timer className="h-3 w-3" />
            {t("eventCard.closingSoon")}
          </span>
        ) : event.featured ? (
          <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-background/95 px-2.5 py-1 text-[11px] font-bold text-foreground shadow-sm">
            <Sparkles className="h-3 w-3 text-primary" />
            {t("eventsBrowse.featured")}
          </span>
        ) : null}
        <span className="absolute bottom-3 left-3 rounded-full bg-black/55 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-white backdrop-blur-sm">
          {event.sport_name}
        </span>
      </div>
      <div className="px-0.5 pt-2.5">
        <h3 className="line-clamp-1 text-[15px] font-semibold text-foreground group-hover:text-primary">
          {event.title}
        </h3>
        <p className="mt-0.5 line-clamp-1 text-sm text-muted-foreground">
          {formatEventDate(event.start_date, i18n.language)}
          {place ? ` · ${place}` : ""}
        </p>
        <p className="mt-1 text-sm text-foreground">
          {event.from_price_cents == null ? (
            <span className="text-muted-foreground">{t("eventCard.seeDetails")}</span>
          ) : event.from_price_cents === 0 ? (
            <span className="font-semibold">{t("globalSearch.free")}</span>
          ) : (
            <>
              <span className="text-muted-foreground">{t("eventCard.from")} </span>
              <span className="font-semibold">${formatMoneyCents(event.from_price_cents, numLocale)}</span>
              <span className="text-muted-foreground"> MXN</span>
            </>
          )}
        </p>
      </div>
    </Link>
  );
}
