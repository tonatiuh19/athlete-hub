import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { X } from "lucide-react";
import type { EventListItem, FilterCity, SportType } from "@shared/api";
import type { MarketplaceFilters } from "@/store/slices/marketplaceSlice";
import {
  activeDateShortcut,
  activePriceBucket,
} from "@/utils/eventSearchShortcuts";
import { cn } from "@/lib/utils";

interface Chip {
  id: string;
  label: string;
  clear: Partial<MarketplaceFilters>;
}

interface ActiveFilterChipsProps {
  filters: MarketplaceFilters;
  sportTypes: SportType[];
  cities: FilterCity[];
  /** Current results — used to label the organizer chip by name. */
  events: EventListItem[];
  onChange: (patch: Partial<MarketplaceFilters>) => void;
  onReset: () => void;
  className?: string;
}

function shortDate(iso: string, locale: string): string {
  const d = new Date(`${iso}T12:00:00`);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleDateString(locale === "es" ? "es-MX" : "en-US", { day: "numeric", month: "short" });
}

/** Removable pills for every active filter on /events. */
export default function ActiveFilterChips({
  filters,
  sportTypes,
  cities,
  events,
  onChange,
  onReset,
  className,
}: ActiveFilterChipsProps) {
  const { t, i18n } = useTranslation();

  const chips = useMemo<Chip[]>(() => {
    const out: Chip[] = [];
    if (filters.q) out.push({ id: "q", label: `“${filters.q}”`, clear: { q: "" } });
    if (filters.sport) {
      const name = sportTypes.find((s) => s.slug === filters.sport)?.name ?? filters.sport;
      out.push({ id: "sport", label: name, clear: { sport: "" } });
    }
    if (filters.organizer) {
      const name =
        events.find((e) => e.organizer_slug === filters.organizer)?.organizer_name ?? filters.organizer;
      out.push({ id: "organizer", label: name, clear: { organizer: "" } });
    }
    if (filters.geoCityId) {
      const c = cities.find((x) => String(x.id) === filters.geoCityId);
      out.push({
        id: "city",
        label: c ? c.city : t("eventsBrowse.city"),
        clear: { geoCityId: "", city: "" },
      });
    } else if (filters.city) {
      out.push({ id: "city", label: filters.city, clear: { city: "" } });
    }
    if (filters.dateFrom || filters.dateTo) {
      const shortcut = activeDateShortcut(filters.dateFrom, filters.dateTo);
      const label = shortcut
        ? t(`globalSearch.date.${shortcut}`)
        : [filters.dateFrom, filters.dateTo]
            .map((d) => (d ? shortDate(d, i18n.language) : "…"))
            .join(" – ");
      out.push({ id: "date", label, clear: { dateFrom: "", dateTo: "" } });
    }
    if (filters.minPrice || filters.maxPrice) {
      const bucket = activePriceBucket(filters.minPrice, filters.maxPrice);
      out.push({
        id: "price",
        label: bucket
          ? t(`globalSearch.priceBucket.${bucket}`)
          : `$${filters.minPrice || 0} – ${filters.maxPrice ? `$${filters.maxPrice}` : "+"}`,
        clear: { minPrice: "", maxPrice: "" },
      });
    }
    return out;
  }, [filters, sportTypes, cities, events, t, i18n.language]);

  if (chips.length === 0) return null;

  return (
    <div className={cn("flex min-w-0 items-center gap-2 overflow-x-auto scrollbar-hide", className)}>
      {chips.map((chip) => (
        <button
          key={chip.id}
          type="button"
          onClick={() => onChange(chip.clear)}
          className="group inline-flex shrink-0 items-center gap-1.5 rounded-full border border-primary/40 bg-primary/10 py-1.5 pl-3 pr-2 text-xs font-semibold text-primary transition-colors hover:bg-primary/15 animate-in fade-in-0 zoom-in-95"
          aria-label={t("eventsBrowse.removeFilter", { label: chip.label })}
        >
          <span className="max-w-[12rem] truncate">{chip.label}</span>
          <X className="h-3.5 w-3.5 opacity-70 group-hover:opacity-100" />
        </button>
      ))}
      {chips.length > 1 ? (
        <button
          type="button"
          onClick={onReset}
          className="shrink-0 px-2 text-xs font-semibold text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          {t("globalSearch.clearAll")}
        </button>
      ) : null}
    </div>
  );
}
