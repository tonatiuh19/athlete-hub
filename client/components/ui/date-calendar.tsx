import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { addMonths, endOfMonth, format, startOfMonth } from "date-fns";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Matcher } from "react-day-picker";

import { cn } from "@/lib/utils";
import { useIsMobile } from "@/hooks/use-mobile";
import { getDateFnsLocale } from "@/utils/dateLocale";
import { Calendar } from "@/components/ui/calendar";

export type DateCalendarView = "year" | "month" | "day";

interface DateCalendarProps {
  selected?: Date;
  onSelect: (date: Date) => void;
  /** Month to open on when nothing is selected (default: today). */
  initialMonth?: Date;
  min?: Date;
  max?: Date;
  /** Ask year → month → day (birth dates: the right year is rarely the one on screen). */
  guided?: boolean;
  /** Most recent year first. */
  newestYearFirst?: boolean;
  /** "month" stops at the month and returns its first day. */
  granularity?: "day" | "month";
  view: DateCalendarView;
  onViewChange: (view: DateCalendarView) => void;
}

// Hover styles only from md: on touch screens they stick under the last tap and look like a choice.
const navButton =
  "inline-flex size-11 shrink-0 items-center justify-center rounded-full text-foreground transition-colors touch-manipulation md:hover:bg-primary/10 md:hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 disabled:pointer-events-none disabled:opacity-30 md:size-9";
const captionButton =
  "inline-flex h-11 min-w-0 items-center justify-center gap-1 whitespace-nowrap rounded-full px-3.5 text-base font-semibold transition-colors touch-manipulation md:hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 md:h-9 md:px-3 md:text-sm";
const optionButton =
  "flex h-12 w-full items-center justify-center rounded-xl text-base font-medium tabular-nums transition-colors touch-manipulation md:hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/60 disabled:pointer-events-none disabled:opacity-30 md:h-10 md:text-sm";
const optionActive = "bg-primary text-primary-foreground md:hover:bg-primary";

const sentenceCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Calendar body shared by every date field: day grid plus quick month and year grids. */
export default function DateCalendar({
  selected,
  onSelect,
  initialMonth,
  min,
  max,
  guided = false,
  newestYearFirst = false,
  granularity = "day",
  view,
  onViewChange,
}: DateCalendarProps) {
  const { t, i18n } = useTranslation();
  const isMobile = useIsMobile();
  const locale = getDateFnsLocale(i18n.language);
  const minMonth = min ? startOfMonth(min) : undefined;
  const maxMonth = max ? startOfMonth(max) : undefined;
  const clamp = (d: Date) => {
    const m = startOfMonth(d);
    if (minMonth && m < minMonth) return minMonth;
    if (maxMonth && m > maxMonth) return maxMonth;
    return m;
  };
  const [month, setMonth] = useState(() =>
    clamp(selected ?? initialMonth ?? new Date()),
  );
  const [navigated, setNavigated] = useState(false);
  const yearListRef = useRef<HTMLDivElement>(null);

  const year = month.getFullYear();
  const years = useMemo(() => {
    const now = new Date().getFullYear();
    const from = min?.getFullYear() ?? Math.min(now - 5, year);
    const to = max?.getFullYear() ?? Math.max(now + 10, year);
    const list = Array.from({ length: to - from + 1 }, (_, i) => from + i);
    return newestYearFirst ? list.reverse() : list;
  }, [min, max, year, newestYearFirst]);

  // Center the current year. Scrolls only the list, never the page behind.
  useLayoutEffect(() => {
    const list = yearListRef.current;
    const current = list?.querySelector<HTMLElement>("[data-current=true]");
    if (view !== "year" || !list || !current) return;
    list.scrollTop =
      current.offsetTop - list.clientHeight / 2 + current.offsetHeight / 2;
    if (!isMobile) current.focus({ preventScroll: true });
  }, [view, isMobile]);

  const go = (next: DateCalendarView) => {
    setNavigated(true);
    onViewChange(next);
  };
  const disabledDays = useMemo(() => {
    const matchers: Matcher[] = [];
    if (min) matchers.push({ before: min });
    if (max) matchers.push({ after: max });
    return matchers.length ? matchers : undefined;
  }, [min, max]);

  const previous = addMonths(month, -1);
  const next = addMonths(month, 1);
  const monthName = sentenceCase(format(month, "LLLL", { locale }));
  // First guided step: the year on screen is only a starting point, so there is no caption yet.
  const showCaption = !guided || navigated;

  return (
    <div className="mx-auto w-full max-w-sm p-3 [--cell-size:2.75rem] md:w-80 md:[--cell-size:2.25rem]">
      {showCaption ? (
        <div className="flex items-center justify-between gap-1 pb-1">
          <button
            type="button"
            className={cn(navButton, view !== "day" && "invisible")}
            aria-label={t("common.datePicker.previousMonth")}
            disabled={Boolean(minMonth && previous < minMonth)}
            onClick={() => setMonth(previous)}
          >
            <ChevronLeft className="size-5 md:size-4" aria-hidden />
          </button>
          <div className="flex min-w-0 items-center justify-center">
            {view === "day" ? (
              <button
                type="button"
                className={captionButton}
                aria-label={t("common.datePicker.changeMonth", {
                  month: monthName,
                })}
                onClick={() => go("month")}
              >
                {monthName}
                <ChevronDown
                  className="size-4 shrink-0 text-muted-foreground"
                  aria-hidden
                />
              </button>
            ) : null}
            <button
              type="button"
              className={captionButton}
              aria-label={t("common.datePicker.changeYear", { year })}
              aria-expanded={view === "year"}
              onClick={() =>
                go(
                  view === "year"
                    ? granularity === "month"
                      ? "month"
                      : "day"
                    : "year",
                )
              }
            >
              {year}
              <ChevronDown
                className={cn(
                  "size-4 shrink-0 text-muted-foreground transition-transform",
                  view === "year" && "rotate-180",
                )}
                aria-hidden
              />
            </button>
          </div>
          <button
            type="button"
            className={cn(navButton, view !== "day" && "invisible")}
            aria-label={t("common.datePicker.nextMonth")}
            disabled={Boolean(maxMonth && next > maxMonth)}
            onClick={() => setMonth(next)}
          >
            <ChevronRight className="size-5 md:size-4" aria-hidden />
          </button>
        </div>
      ) : null}

      {/* Same height in every view so the sheet never jumps. */}
      <div
        className={
          showCaption
            ? "h-[calc(var(--cell-size)*6+2rem)]"
            : "h-[calc(var(--cell-size)*7+2.25rem)]"
        }
      >
        {view === "year" ? (
          <div
            ref={yearListRef}
            role="group"
            aria-label={t("common.datePicker.pickYear")}
            data-vaul-no-drag
            className="relative grid h-full animate-in fade-in-0 grid-cols-4 content-start gap-1 overflow-y-auto overscroll-contain"
          >
            {years.map((y) => (
              <button
                key={y}
                type="button"
                data-current={y === year}
                aria-pressed={selected?.getFullYear() === y}
                className={cn(
                  optionButton,
                  selected?.getFullYear() === y && optionActive,
                )}
                onClick={() => {
                  setMonth(clamp(new Date(y, month.getMonth(), 1)));
                  go(guided || granularity === "month" ? "month" : "day");
                }}
              >
                {y}
              </button>
            ))}
          </div>
        ) : view === "month" ? (
          <div
            role="group"
            aria-label={t("common.datePicker.pickMonth")}
            className="grid h-full animate-in fade-in-0 grid-cols-3 content-evenly gap-1"
          >
            {Array.from({ length: 12 }, (_, i) => {
              const first = new Date(year, i, 1);
              const active =
                selected?.getFullYear() === year && selected.getMonth() === i;
              return (
                <button
                  key={i}
                  type="button"
                  aria-label={sentenceCase(format(first, "LLLL", { locale }))}
                  aria-pressed={active}
                  autoFocus={!isMobile && i === month.getMonth()}
                  disabled={Boolean(
                    (min && endOfMonth(first) < min) || (max && first > max),
                  )}
                  className={cn(optionButton, active && optionActive)}
                  onClick={() => {
                    if (granularity === "month") {
                      onSelect(first);
                      return;
                    }
                    setMonth(first);
                    go("day");
                  }}
                >
                  {sentenceCase(
                    format(first, "LLL", { locale }).replace(".", ""),
                  )}
                </button>
              );
            })}
          </div>
        ) : (
          <Calendar
            mode="single"
            // Tapping the selected day confirms it; without this it would clear the date.
            required
            locale={locale}
            month={month}
            onMonthChange={(m) => setMonth(clamp(m))}
            startMonth={minMonth}
            endMonth={maxMonth}
            selected={selected}
            onSelect={onSelect}
            disabled={disabledDays}
            autoFocus={!isMobile}
            className="animate-in fade-in-0"
          />
        )}
      </div>
    </div>
  );
}
