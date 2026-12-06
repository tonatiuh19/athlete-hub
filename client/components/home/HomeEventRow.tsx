import { useRef, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowRight, ChevronLeft, ChevronRight } from "lucide-react";
import { motion } from "framer-motion";
import type { EventListItem } from "@shared/api";
import EventTileCard from "@/components/events/EventTileCard";

interface HomeEventRowProps {
  title: string;
  subtitle?: string;
  events: EventListItem[];
  loading?: boolean;
  /** "Ver todos" target (e.g. /events?sport=running). */
  viewAllHref?: string;
  /** Extra controls under the title (e.g. sport chips). */
  toolbar?: ReactNode;
  /** Keep the row visible with an empty state instead of hiding (used by filterable rows). */
  emptyLabel?: string;
}

/**
 * Airbnb-style home row: title + "Ver todos" + arrows, then a horizontal snap rail of
 * image-first cards (≈1.3 cards on phones, 4–5 on desktop). Hides itself when empty.
 */
export default function HomeEventRow({
  title,
  subtitle,
  events,
  loading = false,
  viewAllHref = "/events",
  toolbar,
  emptyLabel,
}: HomeEventRowProps) {
  const { t } = useTranslation();
  const railRef = useRef<HTMLDivElement>(null);

  if (!loading && events.length === 0 && !emptyLabel) return null;

  const scrollBy = (dir: 1 | -1) => {
    const el = railRef.current;
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.9, behavior: "smooth" });
  };

  return (
    <motion.section
      initial={{ opacity: 0, y: 20 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-60px" }}
      transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
      className="px-4 py-5 md:px-6 md:py-7"
    >
      <div className="mx-auto w-full min-w-0 max-w-[1440px]">
        <div className="mb-3 flex items-end justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-xl font-bold tracking-tight text-foreground md:text-2xl">{title}</h2>
            {subtitle ? <p className="mt-0.5 text-sm text-muted-foreground">{subtitle}</p> : null}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Link
              to={viewAllHref}
              className="inline-flex items-center gap-1 text-sm font-semibold text-foreground underline-offset-4 hover:text-primary hover:underline"
            >
              {t("home.rows.viewAll")}
              <ArrowRight className="h-4 w-4 md:hidden" />
            </Link>
            {events.length > 3 ? (
              <div className="ml-1 hidden gap-1.5 md:flex">
                {([-1, 1] as const).map((dir) => (
                  <button
                    key={dir}
                    type="button"
                    onClick={() => scrollBy(dir)}
                    className="flex h-8 w-8 items-center justify-center rounded-full border border-border bg-card text-foreground shadow-sm transition-all hover:scale-105 hover:shadow-md"
                    aria-label={dir === -1 ? t("home.hero.prev") : t("home.hero.next")}
                  >
                    {dir === -1 ? <ChevronLeft className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        </div>

        {toolbar ? <div className="mb-4">{toolbar}</div> : null}

        {!loading && events.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-border px-4 py-10 text-center text-sm text-muted-foreground">
            {emptyLabel}
          </p>
        ) : (
          <div
            ref={railRef}
            className="-mx-4 flex snap-x snap-mandatory scroll-px-4 gap-4 overflow-x-auto px-4 pb-2 scrollbar-hide md:-mx-6 md:scroll-px-6 md:gap-5 md:px-6"
          >
            {loading
              ? Array.from({ length: 5 }).map((_, i) => (
                  <div key={i} className="w-[72%] shrink-0 sm:w-[44%] md:w-[30%] lg:w-[23%] xl:w-[18.5%]">
                    <div className="aspect-[4/3] animate-pulse rounded-2xl bg-muted/60" />
                    <div className="mt-3 h-4 w-3/4 animate-pulse rounded bg-muted/60" />
                    <div className="mt-2 h-3 w-1/2 animate-pulse rounded bg-muted/40" />
                  </div>
                ))
              : events.map((ev) => (
                  <div key={ev.slug} className="w-[72%] shrink-0 snap-start sm:w-[44%] md:w-[30%] lg:w-[23%] xl:w-[18.5%]">
                    <EventTileCard event={ev} />
                  </div>
                ))}
          </div>
        )}
      </div>
    </motion.section>
  );
}
