import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameMonth,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import { motion } from "framer-motion";
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Info,
  RefreshCw,
  Store,
  Truck,
} from "lucide-react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { fetchPayoutCalendar } from "@/store/slices/staffPortalSlice";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { formatMoneyCents } from "@/utils/eventFormat";
import { getDateFnsLocale, getNumberLocale } from "@/utils/dateLocale";
import type { PayoutCalendarDay, PayoutDayStatus } from "@shared/payoutCalendar";

const STATUS_STYLE: Record<PayoutDayStatus, { chip: string; dot: string; icon: typeof CheckCircle2 }> = {
  paid: { chip: "bg-success/15 text-success border-success/30", dot: "bg-success", icon: CheckCircle2 },
  in_transit: { chip: "bg-primary/15 text-primary border-primary/40", dot: "bg-primary", icon: Truck },
  estimated: { chip: "border-dashed border-primary/50 bg-primary/5 text-foreground", dot: "bg-primary/50", icon: Clock },
  failed: { chip: "bg-destructive/10 text-destructive border-destructive/40", dot: "bg-destructive", icon: AlertTriangle },
  unscheduled: { chip: "bg-muted text-muted-foreground border-border", dot: "bg-muted-foreground", icon: Clock },
};

const keyOf = (d: Date) => format(d, "yyyy-MM-dd");
const dateOf = (key: string) => new Date(`${key}T12:00:00`);

/** "Calendario de depósitos": when each peso of the organizer's sales reaches their bank. */
export default function PayoutDepositCalendar() {
  const { t, i18n } = useTranslation();
  const dispatch = useAppDispatch();
  const { payoutCalendar: cal, loadingPayoutCalendar: loading, payoutCalendarError: error } = useAppSelector(
    (s) => s.staffPortal,
  );
  const numLocale = getNumberLocale(i18n.language);
  const dateLocale = getDateFnsLocale(i18n.language);
  const money = (cents: number) => `$${formatMoneyCents(cents, numLocale)}`;
  // Calendar cells are narrow on phones: "$127.7 k" instead of a truncated "$127,…".
  const compactMoney = (cents: number) =>
    `$${new Intl.NumberFormat(numLocale, { notation: "compact", maximumFractionDigits: 1 }).format(cents / 100)}`;
  const wholeMoney = (cents: number) => `$${formatMoneyCents(cents, numLocale).replace(/\.\d+$/, "")}`;

  const [month, setMonth] = useState(() => startOfMonth(new Date()));
  const [selected, setSelected] = useState<string | null>(null);
  const [gridOpen, setGridOpen] = useState(false);

  useEffect(() => {
    void dispatch(fetchPayoutCalendar());
  }, [dispatch]);

  const todayKey = keyOf(new Date());
  const byDate = useMemo(() => {
    const m = new Map<string, PayoutCalendarDay[]>();
    for (const d of cal?.days ?? []) {
      if (!d.date) continue;
      m.set(d.date, [...(m.get(d.date) ?? []), d]);
    }
    return m;
  }, [cal]);

  // Open on the month of the next deposit so the first thing seen is what's coming.
  useEffect(() => {
    const next = cal?.days.find((d) => d.date && d.date >= todayKey && d.status !== "paid");
    if (next) setMonth(startOfMonth(dateOf(next.date)));
  }, [cal, todayKey]);

  const upcoming = (cal?.days ?? []).filter((d) => d.status !== "paid" && d.status !== "failed");
  const past = (cal?.days ?? []).filter((d) => d.status === "paid" || d.status === "failed").reverse();
  const nextDeposit = upcoming.find((d) => d.date);

  if (loading && !cal) return <PayoutDepositCalendarSkeleton />;

  if (error && !cal) {
    return (
      <section className="card-sport space-y-3 p-5" data-testid="payout-calendar-error">
        <Header t={t} />
        <p className="text-sm text-muted-foreground">{t("staffPortal.payouts.calendar.error")}</p>
        <Button type="button" variant="outline" size="sm" className="gap-2" onClick={() => void dispatch(fetchPayoutCalendar())}>
          <RefreshCw className="h-4 w-4" />
          {t("staffPortal.payouts.calendar.retry")}
        </Button>
      </section>
    );
  }

  if (!cal) return null;

  if (!cal.available) {
    return (
      <section className="card-sport space-y-2 p-5" data-testid="payout-calendar-unavailable">
        <Header t={t} />
        <p className="text-sm text-muted-foreground">{t(`staffPortal.payouts.calendar.unavailable.${cal.reason ?? "no_account"}`)}</p>
      </section>
    );
  }

  const weeks = eachDayOfInterval({
    start: startOfWeek(startOfMonth(month), { weekStartsOn: 1 }),
    end: endOfWeek(endOfMonth(month), { weekStartsOn: 1 }),
  });
  const weekdayLabels = weeks.slice(0, 7).map((d) => format(d, "EEEEEE", { locale: dateLocale }));
  const selectedDays = selected ? byDate.get(selected) ?? [] : [];
  const schedule = cal.schedule;

  const dayLabel = (key: string) => format(dateOf(key), t("staffPortal.payouts.calendar.dayFormat"), { locale: dateLocale });

  const DepositRow = ({ d }: { d: PayoutCalendarDay }) => {
    const style = STATUS_STYLE[d.status];
    const Icon = style.icon;
    return (
      <li className="rounded-xl border border-border bg-card p-3" data-testid={`payout-row-${d.status}`}>
        <div className="flex items-start gap-3">
          <span className={cn("mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border", style.chip)}>
            <Icon className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-x-3">
              <span className="min-w-0 font-semibold first-letter:uppercase">
                {d.date ? dayLabel(d.date) : t("staffPortal.payouts.calendar.whenYouRequest")}
              </span>
              <span className="shrink-0 whitespace-nowrap text-base font-bold tabular-nums">{money(d.amount_cents)}</span>
            </div>
            <div className="text-xs text-muted-foreground">{t(`staffPortal.payouts.calendar.status.${d.status}`)}</div>
            {d.events.length > 0 ? (
              <ul className="mt-2 space-y-1">
                {d.events.map((e) => (
                  <li key={e.event_id ?? "other"} className="flex justify-between gap-3 text-xs">
                    <span className="min-w-0 truncate">{e.title ?? t("staffPortal.payouts.calendar.otherMovements")}</span>
                    <span className="shrink-0 whitespace-nowrap tabular-nums text-muted-foreground">{money(e.amount_cents)}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </div>
      </li>
    );
  };

  return (
    <motion.section
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className="card-sport space-y-5 p-4 sm:p-5"
      data-testid="payout-calendar"
    >
      <Header t={t} />

      {/* Totals */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl bg-triboo-black p-4 text-white" data-testid="payout-next">
          <div className="text-xs opacity-70">{t("staffPortal.payouts.calendar.nextDeposit")}</div>
          <div className="mt-1 text-2xl font-bold tabular-nums">{nextDeposit ? money(nextDeposit.amount_cents) : "—"}</div>
          <div className="text-xs opacity-80 first-letter:uppercase">
            {nextDeposit ? dayLabel(nextDeposit.date) : t("staffPortal.payouts.calendar.nothingScheduled")}
          </div>
        </div>
        <div className="rounded-xl border border-border p-4">
          <div className="text-xs text-muted-foreground">{t("staffPortal.payouts.calendar.totalUpcoming")}</div>
          <div className="mt-1 text-xl font-bold tabular-nums">{money(cal.totals.upcoming_cents + cal.totals.in_transit_cents)}</div>
          <div className="text-xs text-muted-foreground">{t("staffPortal.payouts.calendar.totalUpcomingHint")}</div>
        </div>
        <div className="rounded-xl border border-border p-4">
          <div className="text-xs text-muted-foreground">{t("staffPortal.payouts.calendar.totalPaid")}</div>
          <div className="mt-1 text-xl font-bold tabular-nums text-success">{money(cal.totals.paid_cents)}</div>
          <div className="text-xs text-muted-foreground">{t("staffPortal.payouts.calendar.totalPaidHint")}</div>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] xl:gap-8">
        {/* Calendar grid: collapsible on phones, always open from md */}
        <div className="order-2 lg:order-1">
          <button
            type="button"
            className="flex w-full items-center justify-between rounded-xl border border-border px-3 py-2 text-sm font-semibold md:hidden"
            onClick={() => setGridOpen((v) => !v)}
            aria-expanded={gridOpen}
          >
            {t("staffPortal.payouts.calendar.showMonth")}
            <ChevronDown className={cn("h-4 w-4 transition-transform", gridOpen && "rotate-180")} />
          </button>
          <div className={cn("mt-3 md:mt-0 md:block", gridOpen ? "block" : "hidden")} data-testid="payout-grid">
            <div className="mb-3 flex items-center justify-between">
              <Button type="button" variant="ghost" size="icon" onClick={() => setMonth((m) => addMonths(m, -1))} aria-label={t("staffPortal.payouts.calendar.prevMonth")}>
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <div className="text-sm font-bold first-letter:uppercase xl:text-base">{format(month, "MMMM yyyy", { locale: dateLocale })}</div>
              <Button type="button" variant="ghost" size="icon" onClick={() => setMonth((m) => addMonths(m, 1))} aria-label={t("staffPortal.payouts.calendar.nextMonth")}>
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
            <div className="grid grid-cols-7 gap-1 text-center text-[11px] xl:gap-1.5 xl:text-xs font-semibold uppercase text-muted-foreground">
              {weekdayLabels.map((w, i) => (
                <div key={i}>{w}</div>
              ))}
            </div>
            <div className="mt-1 grid grid-cols-7 gap-1 xl:gap-1.5">
              {weeks.map((d) => {
                const key = keyOf(d);
                const entries = byDate.get(key) ?? [];
                const total = entries.reduce((s, e) => s + e.amount_cents, 0);
                const status = entries[0]?.status;
                const inMonth = isSameMonth(d, month);
                const isToday = key === todayKey;
                return (
                  <button
                    key={key}
                    type="button"
                    disabled={entries.length === 0}
                    onClick={() => setSelected(selected === key ? null : key)}
                    data-testid={entries.length ? `payout-day-${key}` : undefined}
                    className={cn(
                      "flex min-h-[52px] flex-col items-center justify-start rounded-lg border p-1 text-xs transition-all sm:min-h-[64px] xl:min-h-[88px] xl:items-start xl:p-2 xl:text-sm",
                      inMonth ? "" : "opacity-40",
                      entries.length ? cn(STATUS_STYLE[status!].chip, "hover:scale-[1.03]") : "border-transparent",
                      selected === key && "ring-2 ring-ring",
                      isToday && !entries.length && "border-border font-bold",
                    )}
                  >
                    <span className={cn("font-semibold", isToday && "underline underline-offset-2")}>{format(d, "d")}</span>
                    {entries.length ? (
                      <>
                        <span className="mt-0.5 w-full truncate text-[10px] font-bold tabular-nums sm:hidden">
                          {compactMoney(total)}
                        </span>
                        <span className="mt-0.5 hidden w-full truncate text-[11px] font-bold tabular-nums sm:block xl:mt-auto xl:text-xs">
                          {wholeMoney(total)}
                        </span>
                      </>
                    ) : null}
                  </button>
                );
              })}
            </div>
            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
              {(["paid", "in_transit", "estimated"] as const).map((s) => (
                <span key={s} className="inline-flex items-center gap-1.5">
                  <span className={cn("h-2 w-2 rounded-full", STATUS_STYLE[s].dot)} />
                  {t(`staffPortal.payouts.calendar.legend.${s}`)}
                </span>
              ))}
            </div>
            {selected && selectedDays.length ? (
              <ul className="mt-3 space-y-2" data-testid="payout-selected-day">
                {selectedDays.map((d) => (
                  <DepositRow key={`${d.date}-${d.status}`} d={d} />
                ))}
              </ul>
            ) : null}
          </div>
        </div>

        {/* Lists: first on mobile */}
        <div className="order-1 space-y-4 lg:order-2">
          <div>
            <h4 className="mb-2 text-sm font-bold">{t("staffPortal.payouts.calendar.upcomingTitle")}</h4>
            {upcoming.length === 0 ? (
              <p className="rounded-xl bg-muted/40 p-3 text-sm text-muted-foreground">{t("staffPortal.payouts.calendar.upcomingEmpty")}</p>
            ) : (
              <ul className="space-y-2 lg:max-h-[560px] lg:overflow-y-auto lg:pr-1" data-testid="payout-upcoming">
                {upcoming.slice(0, 8).map((d) => (
                  <DepositRow key={`${d.date}-${d.status}`} d={d} />
                ))}
              </ul>
            )}
          </div>
          {past.length > 0 ? (
            <details className="group">
              <summary className="flex cursor-pointer list-none items-center justify-between text-sm font-bold">
                {t("staffPortal.payouts.calendar.pastTitle", { count: past.length })}
                <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" />
              </summary>
              <ul className="mt-2 space-y-2" data-testid="payout-past">
                {past.slice(0, 12).map((d) => (
                  <DepositRow key={`${d.date}-${d.status}`} d={d} />
                ))}
              </ul>
            </details>
          ) : null}
        </div>
      </div>

      {/* How it works */}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex gap-3 rounded-xl bg-muted/40 p-3 text-xs" data-testid="payout-explainer">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          <div className="space-y-1">
            <p className="font-semibold">{t("staffPortal.payouts.calendar.howTitle")}</p>
            <p className="text-muted-foreground">
              {schedule
                ? t(`staffPortal.payouts.calendar.how.${schedule.interval}`, {
                    count: schedule.delay_days,
                    weekday: schedule.weekly_anchor
                      ? t(`staffPortal.payouts.calendar.weekdays.${schedule.weekly_anchor}`)
                      : "",
                    day: schedule.monthly_anchor ?? 1,
                  })
                : t("staffPortal.payouts.calendar.how.daily", { count: 0 })}
            </p>
            <p className="text-muted-foreground">{t("staffPortal.payouts.calendar.howEstimates")}</p>
          </div>
        </div>
        <div className="flex gap-3 rounded-xl bg-muted/40 p-3 text-xs" data-testid="payout-oxxo-note">
          <Store className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          <div className="space-y-1">
            <p className="font-semibold">{t("staffPortal.payouts.calendar.oxxoTitle")}</p>
            <p className="text-muted-foreground">{t("staffPortal.payouts.calendar.oxxoBody")}</p>
          </div>
        </div>
      </div>
    </motion.section>
  );
}

function Header({ t }: { t: (k: string) => string }) {
  return (
    <div className="flex items-start gap-3">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
        <CalendarDays className="h-5 w-5" />
      </span>
      <div>
        <h3 className="text-base font-bold">{t("staffPortal.payouts.calendar.title")}</h3>
        <p className="text-sm text-muted-foreground">{t("staffPortal.payouts.calendar.subtitle")}</p>
      </div>
    </div>
  );
}

export function PayoutDepositCalendarSkeleton() {
  return (
    <section className="card-sport space-y-4 p-5" data-testid="payout-calendar-skeleton">
      <div className="flex items-center gap-3">
        <Skeleton className="h-10 w-10 rounded-xl" />
        <div className="space-y-2">
          <Skeleton className="h-4 w-48" />
          <Skeleton className="h-3 w-72" />
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-24 rounded-xl" />
        ))}
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <Skeleton className="h-64 rounded-xl" />
        <div className="space-y-2">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-16 rounded-xl" />
          ))}
        </div>
      </div>
    </section>
  );
}
