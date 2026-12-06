import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { AnimatePresence, motion } from "framer-motion";
import {
  CalendarDays,
  Grid3X3,
  Loader2,
  Map,
  MapPin,
  SearchX,
  SlidersHorizontal,
} from "lucide-react";
import MetaHelmet, { DEFAULT_OG_IMAGE } from "@/components/MetaHelmet";
import EventsCalendarView from "@/components/events/EventsCalendarView";
import EventsFiltersSheet from "@/components/events/EventsFiltersSheet";
import ActiveFilterChips from "@/components/events/ActiveFilterChips";
import SportTypesChipCarousel from "@/components/events/SportTypesChipCarousel";
import EventsMap from "@/components/events/EventsMap";
import MapEventPreview from "@/components/events/MapEventPreview";
import EventTileCard from "@/components/events/EventTileCard";
import { SportChipsSkeleton } from "@/components/home/homeSkeletonPrimitives";
import MarketplaceBrowseHeroBackdrop from "@/components/events/MarketplaceBrowseHeroBackdrop";
import { Button } from "@/components/ui/button";
import { useIsDarkTheme } from "@/hooks/use-is-dark-theme";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  fetchFilterCities,
  fetchMarketplaceEvents,
  fetchSportTypes,
  resetFilters,
  setFilters,
  setSelectedEventSlug,
  setViewMode,
  type EventsViewMode,
} from "@/store/slices/marketplaceSlice";
import { cn } from "@/lib/utils";
import {
  filtersFromSearchParams,
  marketplaceFiltersToSearchParams,
  normalizeMarketplaceFilters,
} from "@/utils/eventsBrowseFilters";
import { countActiveFilters } from "@/utils/eventSearchShortcuts";

type BrowseView = Extract<EventsViewMode, "grid" | "map" | "calendar">;

/** `?view=` values that survive filter changes; grid is the default and is never written. */
function viewFromParam(value: string | null): BrowseView {
  return value === "map" || value === "calendar" ? value : "grid";
}

/** Full-width map fills the viewport below the sticky header + toolbar. */
function useFullMapHeight(): number {
  const compute = () => Math.max(420, Math.min(900, window.innerHeight - 190));
  const [height, setHeight] = useState(() =>
    typeof window === "undefined" ? 560 : compute(),
  );
  useEffect(() => {
    const onResize = () => setHeight(compute());
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return height;
}

export default function EventsBrowse() {
  const { t } = useTranslation();
  const isDark = useIsDarkTheme();
  const dispatch = useAppDispatch();
  const [searchParams, setSearchParams] = useSearchParams();
  const {
    events,
    total,
    filters,
    viewMode,
    selectedEventSlug,
    sportTypes,
    cities,
    loadingEvents,
    loadingMeta,
    error,
  } = useAppSelector((s) => s.marketplace);

  const view: BrowseView =
    viewMode === "map" || viewMode === "calendar" ? viewMode : "grid";
  const mapHeight = useFullMapHeight();
  const skipUrlSyncRef = useRef(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const activeCount = countActiveFilters(filters);

  const writeUrl = useCallback(
    (nextFilters: typeof filters, nextView: BrowseView) => {
      const params = marketplaceFiltersToSearchParams(nextFilters);
      if (nextView !== "grid") params.set("view", nextView);
      skipUrlSyncRef.current = true;
      setSearchParams(params, { replace: true });
    },
    [setSearchParams],
  );

  const applyFiltersPatch = useCallback(
    (patch: Partial<typeof filters>) => {
      const next = normalizeMarketplaceFilters({ ...filters, ...patch });
      dispatch(setFilters(patch));
      writeUrl(next, view);
    },
    [dispatch, filters, view, writeUrl],
  );

  const resetAllFilters = useCallback(() => {
    dispatch(resetFilters());
    const params = new URLSearchParams();
    if (view !== "grid") params.set("view", view);
    skipUrlSyncRef.current = true;
    setSearchParams(params, { replace: true });
  }, [dispatch, setSearchParams, view]);

  const changeView = useCallback(
    (next: BrowseView) => {
      dispatch(setViewMode(next));
      writeUrl(filters, next);
    },
    [dispatch, filters, writeUrl],
  );

  useEffect(() => {
    dispatch(fetchSportTypes());
    dispatch(fetchFilterCities());
  }, [dispatch]);

  // URL → store (initial load, back/forward, and navigations from the full-screen search).
  useEffect(() => {
    if (skipUrlSyncRef.current) {
      skipUrlSyncRef.current = false;
      return;
    }
    dispatch(setFilters(filtersFromSearchParams(searchParams)));
    dispatch(setViewMode(viewFromParam(searchParams.get("view"))));
  }, [searchParams, dispatch]);

  useEffect(() => {
    const promise = dispatch(fetchMarketplaceEvents(filters));
    return () => promise.abort();
  }, [dispatch, filters]);

  useEffect(() => {
    if (events.length > 0 && !selectedEventSlug) {
      dispatch(setSelectedEventSlug(events[0].slug));
    }
  }, [events, selectedEventSlug, dispatch]);

  const selectedEvent = useMemo(
    () => events.find((e) => e.slug === selectedEventSlug) ?? events[0],
    [events, selectedEventSlug],
  );

  const mappableCount = useMemo(
    () =>
      events.filter((e) => e.location_lat != null && e.location_lng != null)
        .length,
    [events],
  );

  const isInitialLoad = loadingEvents && events.length === 0;
  const hasEvents = events.length > 0;

  const viewButtons: {
    mode: BrowseView;
    icon: typeof Grid3X3;
    label: string;
  }[] = [
    { mode: "grid", icon: Grid3X3, label: t("eventsBrowse.viewGrid") },
    { mode: "map", icon: Map, label: t("eventsBrowse.viewMap") },
    {
      mode: "calendar",
      icon: CalendarDays,
      label: t("eventsBrowse.viewCalendar"),
    },
  ];

  // Plain render function (not a nested component) so the active pill animates instead of remounting.
  const renderViewSwitch = (className: string, layoutId: string) => (
    <div
      className={cn(
        "flex shrink-0 gap-0.5 rounded-full border border-border/70 bg-card/90 p-1",
        className,
      )}
      role="tablist"
      aria-label={t("eventsBrowse.viewSwitchLabel")}
    >
      {viewButtons.map(({ mode, icon: Icon, label }) => {
        const active = view === mode;
        return (
          <button
            key={mode}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => changeView(mode)}
            className={cn(
              "relative inline-flex h-9 md:h-10 items-center justify-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-colors lg:px-4",
              active
                ? "text-primary-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
            title={label}
            aria-label={label}
          >
            {active ? (
              <motion.span
                layoutId={layoutId}
                className="absolute inset-0 rounded-full bg-primary shadow-glow-triboo"
                transition={{ type: "spring", stiffness: 420, damping: 34 }}
              />
            ) : null}
            <Icon className="relative h-4 w-4" />
            <span className="relative hidden lg:inline">{label}</span>
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="flex min-h-full w-full min-w-0 flex-1 flex-col overflow-x-clip">
      <MetaHelmet
        title={t("eventsBrowse.pageTitle")}
        description={t("eventsBrowse.pageSubtitle")}
        image={DEFAULT_OG_IMAGE}
        imageAlt={t("eventsBrowse.metaImageAlt")}
        path="/events"
        alternateLocales
        keywords={[
          "Triboo Sport",
          "sports events",
          "race calendar",
          "triathlon",
          "marathon",
          "Mexico events",
        ]}
      />

      {/* Compact title band */}
      <section
        className={cn("relative overflow-hidden", !isDark && "bg-background")}
      >
        <MarketplaceBrowseHeroBackdrop isDark={isDark} />
        <div className="relative mx-auto w-full max-w-[1600px] px-4 pb-3 pt-4 md:px-6 md:pb-4 md:pt-8 lg:px-8">
          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-1">
            <div className="min-w-0">
              <p className="mb-1 hidden text-xs font-semibold uppercase tracking-widest text-primary md:block">
                {t("eventsBrowse.eyebrow")}
              </p>
              <h1 className="text-xl font-black tracking-tight text-foreground md:text-4xl">
                {t("eventsBrowse.pageTitle")}
              </h1>
            </div>
            <p className="hidden max-w-xl text-sm text-muted-foreground lg:block">
              {t("eventsBrowse.pageSubtitle")}
            </p>
          </div>
          <div className="mt-3 min-w-0 md:mt-5">
            {sportTypes.length > 0 ? (
              <SportTypesChipCarousel
                mode="filter"
                showAll
                sportTypes={sportTypes}
                activeSlug={filters.sport}
                onSelect={(sport) => applyFiltersPatch({ sport })}
              />
            ) : loadingMeta ? (
              <SportChipsSkeleton />
            ) : null}
          </div>
        </div>
      </section>

      {/* Sticky toolbar */}
      <div className="sticky top-[3.75rem] z-30 border-y border-border/70 bg-background/85 backdrop-blur-xl supports-[backdrop-filter]:bg-background/70">
        <div className="mx-auto w-full max-w-[1600px] px-4 py-2.5 md:px-6 lg:px-8">
          <div className="flex items-center gap-2 md:gap-3">
            
            <button
              type="button"
              onClick={() => setFiltersOpen(true)}
              className={cn(
                "relative inline-flex h-12 shrink-0 items-center gap-2 rounded-full border px-3.5 text-sm font-semibold transition-all active:scale-[0.98] md:px-5",
                activeCount
                  ? "border-primary/50 bg-primary/10 text-primary"
                  : "border-border bg-card/90 text-foreground hover:border-primary/40",
              )}
              aria-label={t("eventsBrowse.filters")}
              aria-haspopup="dialog"
            >
              <SlidersHorizontal className="h-4 w-4" />
              <span className="hidden sm:inline">
                {t("eventsBrowse.filters")}
              </span>
              {activeCount ? (
                <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-[10px] font-bold text-primary-foreground">
                  {activeCount}
                </span>
              ) : null}
            </button>
            {renderViewSwitch("ml-auto", "events-view-pill")}
          </div>

          <div className="mt-2 flex min-w-0 items-center gap-3">
            <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
              {loadingEvents ? (
                <span className="inline-flex items-center gap-1.5">
                  <Loader2 className="h-3 w-3 animate-spin text-primary" />
                  {t("eventsBrowse.updating")}
                </span>
              ) : (
                t("eventsBrowse.resultsCount", { count: total })
              )}
            </span>
            {view === "map" && mappableCount > 0 ? (
              <span className="hidden shrink-0 items-center gap-1 text-xs text-muted-foreground sm:inline-flex">
                <MapPin className="h-3.5 w-3.5 text-primary" />
                {t("eventsBrowse.onMap", { count: mappableCount })}
              </span>
            ) : null}
            <ActiveFilterChips
              className="flex-1"
              filters={filters}
              sportTypes={sportTypes}
              cities={cities}
              events={events}
              onChange={applyFiltersPatch}
              onReset={resetAllFilters}
            />
          </div>
        </div>
      </div>

      <EventsFiltersSheet
        open={filtersOpen}
        onOpenChange={setFiltersOpen}
        filters={filters}
        sportTypes={sportTypes}
        cities={cities}
        total={total}
        loading={loadingEvents}
        onChange={applyFiltersPatch}
        onReset={resetAllFilters}
      />

      <div
        className={cn(
          "mx-auto w-full",
          view === "map"
            ? "max-w-none"
            : "max-w-[1600px] px-4 py-5 md:px-6 md:py-8 lg:px-8",
        )}
      >
        {isInitialLoad && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <div
                key={i}
                className="overflow-hidden rounded-2xl border border-border bg-card/60"
              >
                <div className="aspect-[16/10] animate-pulse bg-muted/70" />
                <div className="space-y-2 p-4">
                  <div className="h-4 w-3/4 animate-pulse rounded bg-muted/70" />
                  <div className="h-3 w-1/2 animate-pulse rounded bg-muted/50" />
                </div>
              </div>
            ))}
          </div>
        )}

        {error && !isInitialLoad && (
          <p className="py-12 text-center text-destructive">{error}</p>
        )}

        {!isInitialLoad && !error && !hasEvents && (
          <div className="mx-auto flex max-w-md flex-col items-center rounded-3xl border border-border bg-card/60 px-6 py-16 text-center">
            <span className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
              <SearchX className="h-6 w-6" />
            </span>
            <p className="mb-5 text-muted-foreground">
              {t("eventsBrowse.empty")}
            </p>
            <Button
              variant="outline"
              onClick={resetAllFilters}
              className="rounded-full"
            >
              {t("eventsBrowse.reset")}
            </Button>
          </div>
        )}

        {hasEvents && (
          <div
            className={cn(
              "relative transition-opacity",
              loadingEvents && "opacity-60",
            )}
          >
            {view === "grid" && (
              <div className="grid grid-cols-1 gap-x-5 gap-y-8 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
                <AnimatePresence initial={false} mode="popLayout">
                  {events.map((ev, i) => (
                    <motion.div
                      key={ev.slug}
                      layout="position"
                      initial={{ opacity: 0, y: 14 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.97 }}
                      transition={{
                        duration: 0.3,
                        delay: Math.min(i, 8) * 0.03,
                      }}
                      className="h-full"
                    >
                      <EventTileCard event={ev} />
                    </motion.div>
                  ))}
                </AnimatePresence>
              </div>
            )}

            {view === "calendar" && <EventsCalendarView events={events} />}

            {view === "map" && (
              <div className="relative w-full overflow-hidden">
                <EventsMap
                  events={events}
                  selectedSlug={selectedEventSlug}
                  onSelectEvent={(slug) => dispatch(setSelectedEventSlug(slug))}
                  height={mapHeight}
                  className="w-full rounded-none border-0"
                />
                {selectedEvent && <MapEventPreview event={selectedEvent} />}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
