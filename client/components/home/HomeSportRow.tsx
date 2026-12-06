import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { EventListItem } from "@shared/api";
import HomeEventRow from "@/components/home/HomeEventRow";
import SportKindIcon from "@/components/events/SportKindIcon";
import { filterChipClass } from "@/components/search/filterChipClass";
import { cn } from "@/lib/utils";

/**
 * "Por deporte": Airbnb-style category chips (only sports that have upcoming events) that
 * filter one event row inline. "Ver todos" deep-links to /events with the chosen sport.
 */
export default function HomeSportRow({ events, loading }: { events: EventListItem[]; loading: boolean }) {
  const { t } = useTranslation();

  const sports = useMemo(() => {
    const counts = new Map<string, { slug: string; name: string; count: number }>();
    for (const ev of events) {
      const cur = counts.get(ev.sport_slug);
      if (cur) cur.count += 1;
      else counts.set(ev.sport_slug, { slug: ev.sport_slug, name: ev.sport_name, count: 1 });
    }
    return [...counts.values()].sort((a, b) => b.count - a.count);
  }, [events]);

  const [picked, setPicked] = useState<string | null>(null);
  const active = picked && sports.some((s) => s.slug === picked) ? picked : (sports[0]?.slug ?? "");
  const rowEvents = useMemo(() => events.filter((ev) => ev.sport_slug === active), [events, active]);

  // With a single sport this row would just repeat the rows above.
  if (!loading && sports.length < 2) return null;

  return (
    <HomeEventRow
      title={t("home.rows.bySport")}
      events={rowEvents}
      loading={loading}
      viewAllHref={active ? `/events?sport=${encodeURIComponent(active)}` : "/events"}
      toolbar={
        (
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 scrollbar-hide md:mx-0 md:px-0" role="tablist">
            {sports.map((s) => {
              const on = s.slug === active;
              return (
                <button
                  key={s.slug}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  onClick={() => setPicked(s.slug)}
                  className={filterChipClass(on)}
                >
                  <SportKindIcon
                    sportSlug={s.slug}
                    sportName={s.name}
                    className={cn("h-4 w-4", on ? "text-primary" : "text-muted-foreground")}
                  />
                  {s.name}
                  <span className="tabular-nums text-muted-foreground">{s.count}</span>
                </button>
              );
            })}
          </div>
        )
      }
    />
  );
}
