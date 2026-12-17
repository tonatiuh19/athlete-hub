import { useState } from "react";
import { useTranslation } from "react-i18next";
import { format } from "date-fns";
import type { Locale } from "date-fns";
import { fillDailySeries, type DailyRegistrationCount } from "@shared/dailyRegistrations";
import { cn } from "@/lib/utils";

type Range = 14 | 30 | 90;

/** Bar chart of confirmed registrations per day (zero-filled), with a 14/30/90-day toggle. */
export default function RegistrationsTrendChart({
  series,
  today,
  dateLocale,
}: {
  series: DailyRegistrationCount[];
  today: string;
  dateLocale: Locale;
}) {
  const { t } = useTranslation();
  const [range, setRange] = useState<Range>(30);
  const data = fillDailySeries(series, today, range);
  const max = Math.max(1, ...data.map((d) => d.count));
  const total = data.reduce((s, d) => s + d.count, 0);
  const best = data.reduce((b, d) => (d.count > b.count ? d : b), data[0]);
  const label = (date: string) => format(new Date(`${date}T12:00:00Z`), "d MMM", { locale: dateLocale });

  return (
    <div data-testid="overview-trend">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="text-2xl font-extrabold tabular-nums">{total}</div>
          <div className="text-xs text-muted-foreground">
            {t("staffPortal.eventOverview.trend.inRange", { count: range })}
            {best && best.count > 0 ? ` · ${t("staffPortal.eventOverview.trend.best", { date: label(best.date), count: best.count })}` : ""}
          </div>
        </div>
        <div className="inline-flex rounded-xl bg-muted p-1" role="group">
          {([14, 30, 90] as Range[]).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRange(r)}
              aria-pressed={range === r}
              data-testid={`trend-range-${r}`}
              className={cn(
                "min-h-[32px] rounded-lg px-2.5 text-xs font-semibold transition-colors",
                range === r ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t("staffPortal.eventOverview.trend.days", { count: r })}
            </button>
          ))}
        </div>
      </div>
      <div className="flex h-32 items-end gap-[2px]" role="img" aria-label={t("staffPortal.eventOverview.trend.title")}>
        {data.map((d) => (
          <div key={d.date} className="group relative flex h-full flex-1 items-end">
            <div
              className={cn("w-full rounded-t-sm transition-[height] duration-500", d.count > 0 ? "bg-primary group-hover:bg-foreground" : "bg-muted")}
              style={{ height: d.count > 0 ? `${Math.max(6, (d.count / max) * 100)}%` : "3px" }}
            />
            <span className="pointer-events-none absolute -top-7 left-1/2 z-10 hidden -translate-x-1/2 whitespace-nowrap rounded-md bg-foreground px-2 py-0.5 text-[11px] text-background group-hover:block">
              {label(d.date)} · {d.count}
            </span>
          </div>
        ))}
      </div>
      <div className="mt-1.5 flex justify-between text-[11px] text-muted-foreground">
        <span>{data[0] ? label(data[0].date) : ""}</span>
        <span>{t("staffPortal.eventOverview.today")}</span>
      </div>
    </div>
  );
}
