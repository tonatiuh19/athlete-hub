import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Calendar,
  Clock,
  Loader2,
  MapPin,
  RotateCcw,
  Search,
  SlidersHorizontal,
  TrendingUp,
  X,
} from "lucide-react";
import type { EventListItem, SearchSuggestCity, SearchSuggestOrganizer } from "@shared/api";
import EventCardImage from "@/components/events/EventCardImage";
import SearchFiltersPanel from "@/components/search/SearchFiltersPanel";
import { filterChipClass } from "@/components/search/filterChipClass";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  clearGlobalSearchSuggestions,
  closeGlobalSearch,
  fetchGlobalSearchPreview,
  fetchGlobalSearchSuggestions,
  openGlobalSearch,
} from "@/store/slices/globalSearchSlice";
import {
  fetchFilterCities,
  fetchSportTypes,
  type MarketplaceFilters,
} from "@/store/slices/marketplaceSlice";
import { marketplaceFiltersToSearchParams } from "@/utils/eventsBrowseFilters";
import {
  clearRecentSearches,
  countActiveFilters,
  pushRecentSearch,
  readRecentSearches,
} from "@/utils/eventSearchShortcuts";
import { formatEventDate, formatMoneyCents } from "@/utils/eventFormat";
import { cn } from "@/lib/utils";

const EMPTY_DRAFT: MarketplaceFilters = {
  q: "",
  sport: "",
  organizer: "",
  city: "",
  geoCityId: "",
  featured: false,
  dateFrom: "",
  dateTo: "",
  minPrice: "",
  maxPrice: "",
  sort: "date_asc",
};

type ResultItem =
  | { kind: "city"; city: SearchSuggestCity }
  | { kind: "organizer"; organizer: SearchSuggestOrganizer }
  | { kind: "event"; event: EventListItem };

function isTypingTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  return el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName);
}

/**
 * Full-screen search (Intelivoucher-style): live event results, cities and organizers,
 * quick filters, recent and popular searches. Opened from any search pill via
 * `openGlobalSearch()`, or with "/" and ⌘K / Ctrl+K. Enter shows every match on /events.
 */
export default function GlobalSearchOverlay() {
  const { t, i18n } = useTranslation();
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const {
    open,
    openGen,
    previewEvents,
    previewTotal,
    previewLoading,
    suggestions,
    suggestionsLoading,
  } = useAppSelector((s) => s.globalSearch);
  const { filters: browseFilters, sportTypes, cities } = useAppSelector((s) => s.marketplace);

  const [draft, setDraft] = useState<MarketplaceFilters>(EMPTY_DRAFT);
  const [recent, setRecent] = useState<string[]>([]);
  const [highlight, setHighlight] = useState(-1);
  const [filtersExpanded, setFiltersExpanded] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);

  const q = draft.q.trim();
  const hasQuery = q.length >= 2;
  const activeCount = countActiveFilters(draft);

  // Seed the draft on every open: keep the current /events filters when searching from there.
  useEffect(() => {
    if (!open) return;
    setDraft(pathname === "/events" ? { ...EMPTY_DRAFT, ...browseFilters } : EMPTY_DRAFT);
    setRecent(readRecentSearches());
    setHighlight(-1);
    setFiltersExpanded(false);
    // Only on open — later browse-filter changes must not clobber what the user is typing.
  }, [open, openGen]);

  useEffect(() => {
    if (!open) return;
    if (sportTypes.length === 0) dispatch(fetchSportTypes());
    if (cities.length === 0) dispatch(fetchFilterCities());
  }, [open, sportTypes.length, cities.length, dispatch]);

  // Live results respect the quick filters.
  useEffect(() => {
    if (!open) return;
    let promise: { abort: () => void } | null = null;
    const id = window.setTimeout(() => {
      promise = dispatch(fetchGlobalSearchPreview({ ...draft, q: hasQuery ? q : "" }));
    }, 220);
    return () => {
      window.clearTimeout(id);
      promise?.abort();
    };
  }, [open, draft, q, hasQuery, dispatch]);

  useEffect(() => {
    if (!open) return;
    if (!hasQuery) {
      dispatch(clearGlobalSearchSuggestions());
      return;
    }
    let promise: { abort: () => void } | null = null;
    const id = window.setTimeout(() => {
      promise = dispatch(fetchGlobalSearchSuggestions(q));
    }, 220);
    return () => {
      window.clearTimeout(id);
      promise?.abort();
    };
  }, [open, q, hasQuery, dispatch]);

  // Global hotkeys: "/" and ⌘K / Ctrl+K.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const cmdK = (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k";
      const slash = e.key === "/" && !isTypingTarget(e.target);
      if (cmdK || slash) {
        e.preventDefault();
        dispatch(openGlobalSearch());
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dispatch]);

  const cityResults = hasQuery ? (suggestions?.cities ?? []).slice(0, 4) : [];
  const organizerResults = hasQuery ? (suggestions?.organizers ?? []).slice(0, 3) : [];

  const items = useMemo<ResultItem[]>(
    () => [
      ...cityResults.map((city) => ({ kind: "city" as const, city })),
      ...organizerResults.map((organizer) => ({ kind: "organizer" as const, organizer })),
      ...previewEvents.map((event) => ({ kind: "event" as const, event })),
    ],
    [cityResults, organizerResults, previewEvents],
  );

  useEffect(() => {
    setHighlight(-1);
  }, [q, previewEvents]);

  useEffect(() => {
    if (highlight < 0) return;
    resultsRef.current
      ?.querySelector<HTMLElement>(`[data-result-index="${highlight}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [highlight]);

  const close = useCallback(() => dispatch(closeGlobalSearch()), [dispatch]);

  const goToEvents = useCallback(
    (patch: Partial<MarketplaceFilters> = {}) => {
      const next = { ...draft, ...patch };
      if (next.q.trim().length >= 2) setRecent(pushRecentSearch(next.q));
      const params = marketplaceFiltersToSearchParams(next).toString();
      close();
      navigate(params ? `/events?${params}` : "/events");
    },
    [close, draft, navigate],
  );

  const selectItem = useCallback(
    (item: ResultItem) => {
      if (item.kind === "event") {
        if (hasQuery) setRecent(pushRecentSearch(q));
        close();
        navigate(`/events/${item.event.slug}`);
      } else if (item.kind === "city") {
        goToEvents({
          q: "",
          geoCityId: item.city.id ? String(item.city.id) : "",
          city: item.city.id ? "" : item.city.city,
        });
      } else {
        goToEvents({ q: "", organizer: item.organizer.slug });
      }
    },
    [close, goToEvents, hasQuery, navigate, q],
  );

  const patchDraft = useCallback((patch: Partial<MarketplaceFilters>) => {
    setDraft((d) => ({ ...d, ...patch }));
  }, []);

  const onInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" && items.length) {
      e.preventDefault();
      setHighlight((i) => (i + 1) % items.length);
    } else if (e.key === "ArrowUp" && items.length) {
      e.preventDefault();
      setHighlight((i) => (i <= 0 ? items.length - 1 : i - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (highlight >= 0 && items[highlight]) selectItem(items[highlight]);
      else goToEvents();
    }
  };

  const numLocale = i18n.language === "es" ? "es-MX" : "en-US";
  const popularCities = useMemo(
    () => [...cities].sort((a, b) => b.event_count - a.event_count).slice(0, 6),
    [cities],
  );

  let index = -1;
  const nextIndex = () => (index += 1);

  const resultRowClass = (i: number) =>
    cn(
      "group flex w-full min-w-0 items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition-colors",
      highlight === i ? "bg-primary/10 ring-1 ring-primary/30" : "hover:bg-muted/60",
    );

  return (
    <DialogPrimitive.Root open={open} onOpenChange={(o) => (o ? dispatch(openGlobalSearch()) : close())}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-background/70 backdrop-blur-md data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          className="fixed inset-0 z-50 flex flex-col bg-background/95 outline-none data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=open]:slide-in-from-top-4 duration-300"
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            inputRef.current?.focus();
          }}
        >
          <DialogPrimitive.Title className="sr-only">{t("globalSearch.title")}</DialogPrimitive.Title>
          <DialogPrimitive.Description className="sr-only">
            {t("globalSearch.description")}
          </DialogPrimitive.Description>

          <div
            className="pointer-events-none absolute inset-x-0 top-0 h-48 bg-[radial-gradient(ellipse_at_50%_-20%,hsl(var(--primary)/0.18),transparent_65%)]"
            aria-hidden
          />

          {/* Search bar */}
          <div className="relative shrink-0 border-b border-border/70 pt-[max(0.75rem,env(safe-area-inset-top))]">
            <div className="mx-auto flex w-full max-w-6xl items-center gap-2 px-3 pb-3 sm:gap-3 sm:px-6">
              <button
                type="button"
                onClick={close}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground sm:hidden"
                aria-label={t("globalSearch.close")}
              >
                <ArrowLeft className="h-5 w-5" />
              </button>
              <div className="flex h-12 min-w-0 flex-1 items-center gap-2 rounded-2xl border border-primary/40 bg-card px-3 shadow-glow-triboo sm:h-14 sm:px-4">
                <Search className="h-5 w-5 shrink-0 text-primary" aria-hidden />
                <input
                  ref={inputRef}
                  type="text"
                  value={draft.q}
                  onChange={(e) => patchDraft({ q: e.target.value })}
                  onKeyDown={onInputKeyDown}
                  placeholder={t("globalSearch.placeholder")}
                  className="h-full min-w-0 flex-1 bg-transparent text-base text-foreground outline-none placeholder:text-muted-foreground sm:text-lg"
                  autoComplete="off"
                  enterKeyHint="search"
                  role="combobox"
                  aria-expanded={items.length > 0}
                  aria-controls="global-search-results"
                  aria-activedescendant={highlight >= 0 ? `global-search-item-${highlight}` : undefined}
                />
                {suggestionsLoading || previewLoading ? (
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin text-primary" aria-hidden />
                ) : null}
                {draft.q ? (
                  <button
                    type="button"
                    onClick={() => {
                      patchDraft({ q: "" });
                      inputRef.current?.focus();
                    }}
                    className="shrink-0 rounded-full p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    aria-label={t("home.hero.searchClear")}
                  >
                    <X className="h-4 w-4" />
                  </button>
                ) : null}
                <kbd className="hidden shrink-0 rounded-md border border-border bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground md:inline">
                  Esc
                </kbd>
              </div>
              <button
                type="button"
                onClick={() => setFiltersExpanded((v) => !v)}
                className={cn(
                  "relative flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border transition-colors lg:hidden",
                  filtersExpanded || activeCount
                    ? "border-primary/50 bg-primary/10 text-primary"
                    : "border-border text-muted-foreground hover:text-foreground",
                )}
                aria-label={t("eventsBrowse.filters")}
                aria-expanded={filtersExpanded}
              >
                <SlidersHorizontal className="h-5 w-5" />
                {activeCount ? (
                  <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground">
                    {activeCount}
                  </span>
                ) : null}
              </button>
              <DialogPrimitive.Close className="hidden h-11 shrink-0 items-center rounded-xl px-3 text-sm font-semibold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground sm:inline-flex">
                {t("globalSearch.cancel")}
              </DialogPrimitive.Close>
            </div>
          </div>

          {/* Body */}
          <div className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain">
            <div className="mx-auto grid w-full max-w-6xl grid-cols-1 gap-6 px-4 py-5 sm:px-6 lg:grid-cols-[340px_minmax(0,1fr)] lg:gap-10 lg:py-8">
              {/* Filters + discovery */}
              <aside className={cn("min-w-0 space-y-6", !filtersExpanded && "hidden lg:block")}>
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-foreground">{t("globalSearch.refine")}</h2>
                  {activeCount ? (
                    <button
                      type="button"
                      onClick={() =>
                        patchDraft({
                          sport: "",
                          organizer: "",
                          city: "",
                          geoCityId: "",
                          dateFrom: "",
                          dateTo: "",
                          minPrice: "",
                          maxPrice: "",
                        })
                      }
                      className="inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground hover:text-primary"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      {t("globalSearch.clearFilters")}
                    </button>
                  ) : null}
                </div>
                <SearchFiltersPanel
                  filters={draft}
                  sportTypes={sportTypes}
                  cities={cities}
                  onChange={patchDraft}
                />
              </aside>

              <div ref={resultsRef} id="global-search-results" role="listbox" className="min-w-0 space-y-7">
                {!hasQuery ? (
                  <div className="space-y-6">
                    {recent.length > 0 ? (
                      <section>
                        <div className="mb-2.5 flex items-center justify-between">
                          <h3 className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-muted-foreground">
                            <Clock className="h-3.5 w-3.5 text-primary" />
                            {t("globalSearch.recent")}
                          </h3>
                          <button
                            type="button"
                            onClick={() => {
                              clearRecentSearches();
                              setRecent([]);
                            }}
                            className="text-xs font-semibold text-muted-foreground hover:text-primary"
                          >
                            {t("globalSearch.clearRecent")}
                          </button>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {recent.map((r) => (
                            <button
                              key={r}
                              type="button"
                              className={filterChipClass(false)}
                              onClick={() => patchDraft({ q: r })}
                            >
                              <Clock className="h-3.5 w-3.5 text-muted-foreground" />
                              {r}
                            </button>
                          ))}
                        </div>
                      </section>
                    ) : null}

                    {popularCities.length > 0 ? (
                      <section>
                        <h3 className="mb-2.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-muted-foreground">
                          <TrendingUp className="h-3.5 w-3.5 text-primary" />
                          {t("globalSearch.popular")}
                        </h3>
                        <div className="flex flex-wrap gap-2">
                          {popularCities.map((c) => (
                            <button
                              key={c.id}
                              type="button"
                              className={filterChipClass(false)}
                              onClick={() => goToEvents({ q: "", geoCityId: String(c.id), city: "" })}
                            >
                              <MapPin className="h-3.5 w-3.5 text-primary" />
                              {c.city}
                              <span className="tabular-nums text-muted-foreground">{c.event_count}</span>
                            </button>
                          ))}
                        </div>
                      </section>
                    ) : null}
                  </div>
                ) : null}

                {cityResults.length > 0 ? (
                  <section>
                    <h3 className="mb-1.5 px-3 text-[11px] font-bold uppercase tracking-widest text-muted-foreground">
                      {t("globalSearch.cities")}
                    </h3>
                    <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                      {cityResults.map((city) => {
                        const i = nextIndex();
                        return (
                          <button
                            key={`${city.id ?? city.city}-${city.state ?? ""}`}
                            id={`global-search-item-${i}`}
                            data-result-index={i}
                            role="option"
                            aria-selected={highlight === i}
                            type="button"
                            onMouseEnter={() => setHighlight(i)}
                            onClick={() => selectItem({ kind: "city", city })}
                            className={resultRowClass(i)}
                          >
                            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                              <MapPin className="h-4 w-4" />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-semibold text-foreground">
                                {city.city}
                              </span>
                              <span className="block truncate text-xs text-muted-foreground">
                                {[city.state, t("globalSearch.eventsCount", { count: city.event_count })]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                ) : null}

                {organizerResults.length > 0 ? (
                  <section>
                    <h3 className="mb-1.5 px-3 text-[11px] font-bold uppercase tracking-widest text-muted-foreground">
                      {t("globalSearch.organizers")}
                    </h3>
                    <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                      {organizerResults.map((organizer) => {
                        const i = nextIndex();
                        return (
                          <button
                            key={organizer.slug}
                            id={`global-search-item-${i}`}
                            data-result-index={i}
                            role="option"
                            aria-selected={highlight === i}
                            type="button"
                            onMouseEnter={() => setHighlight(i)}
                            onClick={() => selectItem({ kind: "organizer", organizer })}
                            className={resultRowClass(i)}
                          >
                            <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-border bg-logo-surface">
                              {organizer.logo_url ? (
                                <img
                                  src={organizer.logo_url}
                                  alt=""
                                  className="h-full w-full object-contain p-1"
                                  loading="lazy"
                                />
                              ) : (
                                <Building2 className="h-4 w-4 text-primary" />
                              )}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-semibold text-foreground">
                                {organizer.name}
                              </span>
                              <span className="block truncate text-xs text-muted-foreground">
                                {t("globalSearch.eventsCount", { count: organizer.event_count })}
                              </span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                ) : null}

                <section>
                  <div className="mb-2 flex items-end justify-between gap-3 px-3">
                    <h3 className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">
                      {hasQuery || activeCount ? t("globalSearch.events") : t("globalSearch.upcoming")}
                    </h3>
                    {previewTotal > 0 ? (
                      <span className="text-xs tabular-nums text-muted-foreground">
                        {t("eventsBrowse.resultsCount", { count: previewTotal })}
                      </span>
                    ) : null}
                  </div>

                  {previewLoading && previewEvents.length === 0 ? (
                    <div className="grid gap-2 sm:grid-cols-2">
                      {Array.from({ length: 4 }).map((_, k) => (
                        <div key={k} className="h-[76px] animate-pulse rounded-2xl bg-muted/60" />
                      ))}
                    </div>
                  ) : previewEvents.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-border px-4 py-10 text-center">
                      <p className="text-sm text-muted-foreground">{t("globalSearch.noResults")}</p>
                    </div>
                  ) : (
                    <div className={cn("grid grid-cols-1 gap-1 sm:grid-cols-2", previewLoading && "opacity-60")}>
                      <AnimatePresence initial={false}>
                        {previewEvents.map((event) => {
                          const i = nextIndex();
                          return (
                            <motion.button
                              key={event.slug}
                              layout="position"
                              initial={{ opacity: 0, y: 6 }}
                              animate={{ opacity: 1, y: 0 }}
                              exit={{ opacity: 0 }}
                              transition={{ duration: 0.2 }}
                              id={`global-search-item-${i}`}
                              data-result-index={i}
                              role="option"
                              aria-selected={highlight === i}
                              type="button"
                              onMouseEnter={() => setHighlight(i)}
                              onClick={() => selectItem({ kind: "event", event })}
                              className={resultRowClass(i)}
                            >
                              <EventCardImage
                                src={event.hero_image_url}
                                sportSlug={event.sport_slug}
                                sportName={event.sport_name}
                                displaySize="thumb"
                                className="h-14 w-14 shrink-0 overflow-hidden rounded-xl"
                              />
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-sm font-semibold text-foreground group-hover:text-primary">
                                  {event.title}
                                </span>
                                <span className="mt-0.5 flex items-center gap-1 truncate text-xs text-muted-foreground">
                                  <Calendar className="h-3 w-3 shrink-0 text-primary" />
                                  {formatEventDate(event.start_date, i18n.language)}
                                </span>
                                <span className="flex items-center gap-1 truncate text-xs text-muted-foreground">
                                  <MapPin className="h-3 w-3 shrink-0 text-primary" />
                                  {[event.location_city, event.location_state].filter(Boolean).join(", ")}
                                </span>
                              </span>
                              {event.from_price_cents != null ? (
                                <span className="shrink-0 text-right text-xs font-bold tabular-nums text-primary">
                                  {event.from_price_cents === 0
                                    ? t("globalSearch.free")
                                    : t("eventsBrowse.fromPrice", {
                                        price: formatMoneyCents(event.from_price_cents, numLocale),
                                      })}
                                </span>
                              ) : null}
                            </motion.button>
                          );
                        })}
                      </AnimatePresence>
                    </div>
                  )}
                </section>
              </div>
            </div>
          </div>

          {/* Footer CTA */}
          <div className="shrink-0 border-t border-border/70 bg-background/90 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur sm:px-6">
            <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3">
              <p className="hidden text-xs text-muted-foreground sm:block">
                {t("globalSearch.hint")}
              </p>
              <button
                type="button"
                onClick={() => goToEvents()}
                className="btn-primary inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl px-6 text-sm font-bold sm:w-auto"
              >
                {previewTotal > 0
                  ? t("globalSearch.viewAll", { count: previewTotal })
                  : t("globalSearch.viewAllEvents")}
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
