import { useTranslation } from "react-i18next";
import { RotateCcw, SlidersHorizontal } from "lucide-react";
import type { FilterCity, SportType } from "@shared/api";
import type { MarketplaceFilters } from "@/store/slices/marketplaceSlice";
import SearchFiltersPanel from "@/components/search/SearchFiltersPanel";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useMediaQuery } from "@/hooks/use-media-query";
import { countActiveFilters } from "@/utils/eventSearchShortcuts";
import { cn } from "@/lib/utils";

interface EventsFiltersSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  filters: MarketplaceFilters;
  sportTypes: SportType[];
  cities: FilterCity[];
  total: number;
  loading: boolean;
  onChange: (patch: Partial<MarketplaceFilters>) => void;
  onReset: () => void;
}

/** "Filtros" panel for /events: bottom drawer on mobile, side sheet on desktop. Applies live. */
export default function EventsFiltersSheet({
  open,
  onOpenChange,
  filters,
  sportTypes,
  cities,
  total,
  loading,
  onChange,
  onReset,
}: EventsFiltersSheetProps) {
  const { t } = useTranslation();
  const isDesktop = useMediaQuery("(min-width: 768px)");
  const activeCount = countActiveFilters(filters);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side={isDesktop ? "right" : "bottom"}
        className={cn(
          "flex flex-col gap-0 overflow-hidden border-border/80 bg-card p-0",
          isDesktop
            ? "w-full sm:max-w-md"
            : "max-h-[min(92dvh,760px)] rounded-t-[1.75rem] pb-[env(safe-area-inset-bottom)]",
        )}
      >
        <div className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-primary/10 to-transparent" />
        <SheetHeader className="relative shrink-0 space-y-1 border-b border-border/60 px-5 pb-3 pt-5 text-left">
          {!isDesktop ? <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-border" aria-hidden /> : null}
          <div className="flex items-center gap-2.5 pr-8">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-primary/25 bg-primary/15">
              <SlidersHorizontal className="h-4 w-4 text-primary" />
            </div>
            <div className="min-w-0">
              <SheetTitle className="text-base font-bold text-foreground">
                {t("eventsBrowse.filters")}
              </SheetTitle>
              <SheetDescription className="text-xs">
                {t("eventsBrowse.filtersSheetHint")}
              </SheetDescription>
            </div>
          </div>
        </SheetHeader>

        <div className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5">
          <SearchFiltersPanel
            variant="sheet"
            filters={filters}
            sportTypes={sportTypes}
            cities={cities}
            onChange={onChange}
          />
        </div>

        <div className="relative flex shrink-0 items-center gap-2 border-t border-border/60 bg-card px-5 py-3">
          <button
            type="button"
            onClick={onReset}
            disabled={activeCount === 0 && !filters.q && filters.sort === "date_asc"}
            className="inline-flex h-12 items-center gap-1.5 rounded-2xl px-4 text-sm font-semibold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-40"
          >
            <RotateCcw className="h-4 w-4" />
            {t("globalSearch.clearFilters")}
          </button>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="btn-primary inline-flex h-12 flex-1 items-center justify-center rounded-2xl px-5 text-sm font-bold tabular-nums"
          >
            {loading ? t("eventsBrowse.updating") : t("globalSearch.viewAll", { count: total })}
          </button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
