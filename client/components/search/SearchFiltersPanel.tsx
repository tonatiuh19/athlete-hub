import { useTranslation } from "react-i18next";
import { CalendarDays, CalendarRange, MapPin, Wallet, Zap } from "lucide-react";
import type { FilterCity, SportType } from "@shared/api";
import type { MarketplaceFilters } from "@/store/slices/marketplaceSlice";
import SportTypesChipCarousel from "@/components/events/SportTypesChipCarousel";
import DatePickerField from "@/components/ui/date-picker-field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { filterChipClass } from "@/components/search/filterChipClass";
import {
  DATE_SHORTCUT_IDS,
  PRICE_BUCKETS,
  activeDateShortcut,
  activePriceBucket,
  dateShortcutRange,
} from "@/utils/eventSearchShortcuts";
import { cn } from "@/lib/utils";

export interface SearchFiltersPanelProps {
  filters: MarketplaceFilters;
  sportTypes: SportType[];
  cities: FilterCity[];
  onChange: (patch: Partial<MarketplaceFilters>) => void;
  /** "sheet" adds the custom date range and sort controls. */
  variant?: "overlay" | "sheet";
  className?: string;
}

function GroupLabel({ icon: Icon, children }: { icon: typeof Zap; children: React.ReactNode }) {
  return (
    <p className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-muted-foreground">
      <Icon className="h-3.5 w-3.5 text-primary" aria-hidden />
      {children}
    </p>
  );
}

/** Quick filters shared by the full-screen search and the events "Filtros" sheet. */
export default function SearchFiltersPanel({
  filters,
  sportTypes,
  cities,
  onChange,
  variant = "overlay",
  className,
}: SearchFiltersPanelProps) {
  const { t } = useTranslation();
  const dateShortcut = activeDateShortcut(filters.dateFrom, filters.dateTo);
  const priceBucket = activePriceBucket(filters.minPrice, filters.maxPrice);
  const isSheet = variant === "sheet";

  return (
    <div className={cn("space-y-5", className)}>
      {sportTypes.length > 0 ? (
        <section>
          <GroupLabel icon={Zap}>{t("eventsBrowse.sport")}</GroupLabel>
          <SportTypesChipCarousel
            mode="filter"
            showAll
            sportTypes={sportTypes}
            activeSlug={filters.sport}
            onSelect={(sport) => onChange({ sport: sport === filters.sport ? "" : sport })}
          />
        </section>
      ) : null}

      <section>
        <GroupLabel icon={CalendarDays}>{t("globalSearch.when")}</GroupLabel>
        <div className="flex flex-wrap gap-2">
          {DATE_SHORTCUT_IDS.map((id) => {
            const active = dateShortcut === id;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={active}
                className={filterChipClass(active)}
                onClick={() =>
                  onChange(active ? { dateFrom: "", dateTo: "" } : dateShortcutRange(id))
                }
              >
                {t(`globalSearch.date.${id}`)}
              </button>
            );
          })}
        </div>
        {isSheet ? (
          <div className="mt-3 grid grid-cols-2 gap-2">
            <DatePickerField
              value={filters.dateFrom}
              onChange={(v) => onChange({ dateFrom: v })}
              placeholder={t("eventsBrowse.dateFrom")}
              clearable
              triggerClassName="h-11 rounded-xl bg-background/60 border-border text-foreground hover:border-primary/40"
            />
            <DatePickerField
              value={filters.dateTo}
              onChange={(v) => onChange({ dateTo: v })}
              placeholder={t("eventsBrowse.dateTo")}
              clearable
              minDate={filters.dateFrom ? new Date(`${filters.dateFrom}T12:00:00`) : undefined}
              triggerClassName="h-11 rounded-xl bg-background/60 border-border text-foreground hover:border-primary/40"
            />
          </div>
        ) : null}
      </section>

      <div className="grid gap-5">
        <section>
          <GroupLabel icon={MapPin}>{t("eventsBrowse.city")}</GroupLabel>
          <Select
            value={filters.geoCityId || "all"}
            onValueChange={(v) => onChange({ geoCityId: v === "all" ? "" : v, city: "" })}
          >
            <SelectTrigger className="h-11 rounded-xl border-border bg-background/60">
              <SelectValue placeholder={t("eventsBrowse.allCities")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("eventsBrowse.allCities")}</SelectItem>
              {cities.map((c) => (
                <SelectItem key={c.id} value={String(c.id)}>
                  {c.city}
                  {c.state ? `, ${c.state}` : ""} ({c.event_count})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </section>

        <section>
          <GroupLabel icon={Wallet}>{t("globalSearch.price")}</GroupLabel>
          <div className="flex flex-wrap gap-2">
            {PRICE_BUCKETS.map((b) => {
              const active = priceBucket === b.id;
              return (
                <button
                  key={b.id}
                  type="button"
                  aria-pressed={active}
                  className={filterChipClass(active)}
                  onClick={() =>
                    onChange(
                      active
                        ? { minPrice: "", maxPrice: "" }
                        : { minPrice: b.minPrice, maxPrice: b.maxPrice },
                    )
                  }
                >
                  {t(`globalSearch.priceBucket.${b.id}`)}
                </button>
              );
            })}
          </div>
        </section>
      </div>

      {isSheet ? (
        <section>
          <GroupLabel icon={CalendarRange}>{t("eventsBrowse.sort")}</GroupLabel>
          <Select
            value={filters.sort}
            onValueChange={(v) => onChange({ sort: v as MarketplaceFilters["sort"] })}
          >
            <SelectTrigger className="h-11 rounded-xl border-border bg-background/60">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="date_asc">{t("eventsBrowse.sortDateAsc")}</SelectItem>
              <SelectItem value="date_desc">{t("eventsBrowse.sortDateDesc")}</SelectItem>
              <SelectItem value="price_asc">{t("eventsBrowse.sortPriceAsc")}</SelectItem>
              <SelectItem value="price_desc">{t("eventsBrowse.sortPriceDesc")}</SelectItem>
              <SelectItem value="popular">{t("eventsBrowse.sortPopular")}</SelectItem>
            </SelectContent>
          </Select>
        </section>
      ) : null}
    </div>
  );
}
