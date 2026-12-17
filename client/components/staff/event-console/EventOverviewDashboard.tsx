import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  CheckCircle2,
  Flag,
  Megaphone,
  Link2,
  MapPin,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { format } from "date-fns";
import { toast } from "sonner";
import { dayKeyInZone } from "@shared/dailyRegistrations";
import { eventConsoleHref } from "@/utils/eventConsoleNav";
import { momentumShareParts, nextMilestones, registrationPace } from "@/utils/eventOverview";
import { cn } from "@/lib/utils";
import type { EventOverviewProps } from "./eventOverviewTypes";
import { useEventOverviewModel } from "./useEventOverviewModel";
import AttentionDetail from "./AttentionDetail";
import RegistrationsTrendChart from "./RegistrationsTrendChart";
import EventCommunityCard from "./EventCommunityCard";

/** Event "Resumen" (Centro de mando): hero, quick links, KPIs, pace, money, distances, attention. */
export default function EventOverviewDashboard(props: EventOverviewProps) {
  const { t, numLocale, dateLocale, money, can, live, publicUrl, finance, distances, attention, attentionLink, copyLink, quickLinks, countdown } =
    useEventOverviewModel(props);
  const { eventId, event, summary } = props;
  const n = (v: number) => v.toLocaleString(numLocale);
  const milestones = nextMilestones({
    categories: summary.categories.map((c) => ({ ...c, price_group: props.priceGroups?.[c.id] ?? null })),
    registrationClosesAt: event.registration_closes_at,
    startDate: event.start_date,
  });
  const { topDistance } = momentumShareParts(distances);
  const shareText = [
    t("staffPortal.eventOverview.share.headline", { count: summary.confirmed_count, title: event.title }),
    topDistance ? t("staffPortal.eventOverview.share.topDistance", { distance: topDistance }) : null,
    milestones[0]?.kind === "stageEnds"
      ? t("staffPortal.eventOverview.share.stageEnds", { stage: milestones[0].label, count: milestones[0].days })
      : null,
    publicUrl ? t("staffPortal.eventOverview.share.cta", { url: publicUrl }) : null,
  ]
    .filter(Boolean)
    .join("\n");
  const copyShare = async () => {
    try {
      await navigator.clipboard.writeText(shareText);
      toast.success(t("staffPortal.eventOverview.share.copied"));
    } catch {
      toast.error(t("staffPortal.eventOverview.linkCopyFailed"));
    }
  };

  const today = dayKeyInZone(new Date(), event.timezone || "America/Mexico_City");
  const daily = summary.daily_registrations ?? [];
  const pace = registrationPace(daily, today);
  const trendUp = pace.last7 >= pace.prev7;
  const totalSold = distances.reduce((s, d) => s + d.sold, 0);
  const cap = event.max_registrations && event.max_registrations > 0 ? event.max_registrations : null;
  const avgTicket = finance && finance.collected_count > 0 ? Math.round(finance.collected_cents / finance.collected_count) : null;
  const fees = finance ? finance.triboo_fee_cents + finance.processor_fee_cents : 0;
  const methodTotal = finance ? finance.by_method.reduce((s, m) => s + m.amount_cents, 0) : 0;
  const checkinPct = summary.confirmed_count > 0 ? Math.round((summary.checked_in_count / summary.confirmed_count) * 100) : 0;

  const mini: Array<{ key: string; label: string; value: string; hint?: ReactNode }> = [
    { key: "today", label: t("staffPortal.eventOverview.mini.today"), value: `+${n(pace.today)}` },
    {
      key: "week",
      label: t("staffPortal.eventOverview.mini.week"),
      value: `+${n(pace.last7)}`,
      hint: (
        <span className={cn("inline-flex items-center gap-0.5", trendUp ? "text-success" : "text-destructive")}>
          {trendUp ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
          {t("staffPortal.eventOverview.mini.vsPrev", { count: pace.prev7 })}
        </span>
      ),
    },
    { key: "avgDay", label: t("staffPortal.eventOverview.mini.avgDay"), value: n(pace.dailyAvg7) },
    ...(avgTicket != null ? [{ key: "avgTicket", label: t("staffPortal.eventOverview.mini.avgTicket"), value: money(avgTicket) }] : []),
    ...(finance
      ? [{ key: "refunded", label: t("staffPortal.eventOverview.mini.refunded"), value: money(finance.refunded_cents), hint: t("staffPortal.eventOverview.mini.payments", { count: finance.refunded_count }) }]
      : []),
    { key: "waitlist", label: t("staffPortal.eventHub.statWaitlist"), value: n(summary.waitlist_count) },
    { key: "cancelled", label: t("staffPortal.eventHub.statCancelled"), value: n(summary.cancelled_count) },
    ...(cap ? [{ key: "capacity", label: t("staffPortal.eventOverview.mini.capacity"), value: `${Math.min(100, Math.round((summary.confirmed_count / cap) * 100))}%`, hint: `${n(summary.confirmed_count)} / ${n(cap)}` }] : []),
  ];

  return (
    <div className="space-y-5" data-testid="event-overview-dashboard">
      {/* Hero */}
      <section className="relative overflow-hidden rounded-2xl bg-triboo-black p-5 text-white sm:p-6 animate-slide-up">
        <div className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-primary/25 blur-3xl" />
        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 space-y-2">
            <h2 className="text-xl font-extrabold leading-tight tracking-tight sm:text-2xl">{event.title}</h2>
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm opacity-80">
              {event.sport_name ? <span>{event.sport_name}</span> : null}
              <span className="inline-flex items-center gap-1">
                <Calendar className="h-3.5 w-3.5" />
                {format(new Date(event.start_date), "EEEE d MMM yyyy", { locale: dateLocale })}
              </span>
              {event.location_city ? (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5" />
                  {event.location_city}
                </span>
              ) : null}
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {publicUrl && live ? (
                <button
                  type="button"
                  onClick={copyLink}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-white/10 px-3 text-sm font-semibold transition-colors hover:bg-white/20"
                >
                  <Link2 className="h-4 w-4" />
                  {t("staffPortal.eventOverview.copyLink")}
                </button>
              ) : null}
              {live && summary.confirmed_count > 0 ? (
                <button
                  type="button"
                  onClick={copyShare}
                  title={shareText}
                  data-testid="hero-share"
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-primary px-3 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90"
                >
                  <Megaphone className="h-4 w-4" />
                  {t("staffPortal.eventOverview.share.button")}
                </button>
              ) : null}
            </div>
            {milestones.length > 0 ? (
              <ul className="flex flex-wrap gap-2 pt-1" data-testid="hero-milestones">
                {milestones.map((m) => (
                  <li key={m.kind} className="inline-flex items-center gap-1.5 rounded-full border border-white/20 px-3 py-1 text-xs">
                    <Flag className="h-3 w-3 text-primary" />
                    {t(`staffPortal.eventOverview.milestones.${m.kind}`, { count: m.days, stage: m.label })}
                    <span className="opacity-60">· {format(new Date(m.date), "d MMM", { locale: dateLocale })}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
          {countdown ? (
            <div className="shrink-0 rounded-xl bg-white/10 px-6 py-3 text-center" data-testid="event-countdown">
              <div className="text-4xl font-extrabold tabular-nums text-primary">{countdown.big}</div>
              <div className="text-xs opacity-80">{countdown.small}</div>
            </div>
          ) : null}
        </div>
      </section>

      {/* Quick links */}
      {quickLinks.length > 0 ? (
        <nav aria-label={t("staffPortal.eventOverview.quickLinks")} className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
          {quickLinks.map(({ key, to, icon: Icon, label }) => (
            <Link
              key={key}
              to={to}
              data-testid={`overview-link-${key}`}
              className="group flex min-h-[52px] items-center gap-2.5 rounded-xl border border-border bg-card px-3 py-2.5 transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-sm"
            >
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary transition-colors group-hover:bg-primary group-hover:text-primary-foreground">
                <Icon className="h-4 w-4" />
              </span>
              <span className="min-w-0 text-[13px] font-semibold leading-tight [overflow-wrap:normal] [word-break:keep-all]">{label}</span>
            </Link>
          ))}
        </nav>
      ) : null}

      {/* Main KPIs */}
      <div className={cn("grid gap-3", finance ? "grid-cols-2 xl:grid-cols-4" : "grid-cols-2 lg:grid-cols-3")}>
        <Kpi
          label={t("staffPortal.eventOverview.kpi.confirmed")}
          value={n(summary.confirmed_count)}
          hint={
            finance && finance.oxxo_pending.count > 0
              ? t("staffPortal.eventOverview.kpi.oxxoPendingHint", {
                  count: finance.oxxo_pending.count,
                  amount: money(finance.oxxo_pending.amount_cents),
                })
              : t("staffPortal.eventOverview.kpi.pendingHint", { count: summary.pending_count })
          }
          testId="kpi-confirmed"
        />
        {finance ? (
          <>
            <Kpi
              label={t("staffPortal.eventOverview.kpi.collected")}
              value={money(finance.collected_cents)}
              hint={t("staffPortal.eventOverview.kpi.paymentsHint", { count: finance.collected_count })}
              testId="kpi-collected"
            />
            <Kpi
              label={t("staffPortal.eventFinance.net")}
              value={money(finance.net_cents)}
              highlight
              hint={t("staffPortal.eventOverview.kpi.afterFees", { amount: money(fees) })}
              testId="kpi-net"
              link={can("cobros") ? { to: eventConsoleHref(eventId, "cobros"), label: t("staffPortal.eventFinance.viewDetail") } : undefined}
            />
          </>
        ) : (
          <Kpi label={t("staffPortal.eventHub.statWaitlist")} value={n(summary.waitlist_count)} testId="kpi-waitlist" />
        )}
        <Kpi
          label={t("staffPortal.eventOverview.kpi.checkin")}
          value={n(summary.checked_in_count)}
          suffix={`/ ${n(summary.confirmed_count)}`}
          hint={summary.checked_in_count === 0 ? t("staffPortal.eventOverview.kpi.checkinHint") : `${checkinPct}%`}
          testId="kpi-checkin"
        />
      </div>

      {/* Secondary numbers */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-8" data-testid="overview-mini">
        {mini.map((m) => (
          <div key={m.key} className="rounded-xl border border-border bg-card px-3 py-2.5" data-testid={`mini-${m.key}`}>
            <div className="truncate text-[11px] font-semibold text-muted-foreground">{m.label}</div>
            <div className="truncate text-lg font-extrabold tabular-nums">{m.value}</div>
            {m.hint ? <div className="truncate text-[11px] text-muted-foreground">{m.hint}</div> : null}
          </div>
        ))}
      </div>

      {/* Pace + attention */}
      <div className="grid gap-4 lg:grid-cols-5">
        <Card title={t("staffPortal.eventOverview.trend.title")} className="lg:col-span-3">
          <RegistrationsTrendChart series={daily} today={today} dateLocale={dateLocale} />
        </Card>

        <Card title={t("staffPortal.eventOverview.attentionTitle")} className="lg:col-span-2" testId="overview-attention">
          {attention.length === 0 ? (
            <div className="flex items-center gap-2 rounded-xl bg-success/10 p-3 text-sm font-medium text-success">
              <CheckCircle2 className="h-4 w-4" />
              {t("staffPortal.eventOverview.allGood")}
            </div>
          ) : (
            <ul className="space-y-2">
              {attention.map((item) => {
                const to = attentionLink(item);
                const body = (
                  <>
                    {item.tone !== "neutral" ? <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> : null}
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold">
                        {t(`staffPortal.eventOverview.attention.${item.kind}`, {
                          count: item.count,
                          amount: money(item.amountCents ?? 0),
                        })}
                      </span>
                      <AttentionDetail item={item} timeZone={event.timezone} />
                    </span>
                    {to ? <ArrowRight className="mt-0.5 h-4 w-4 shrink-0" /> : null}
                  </>
                );
                const cls = cn(
                  "flex min-h-[44px] items-start gap-2 rounded-xl border p-3 text-sm",
                  item.tone === "danger" && "border-destructive/40 bg-destructive/10 text-destructive",
                  item.tone === "warning" && "border-primary/30 bg-primary/10 text-foreground",
                  item.tone === "neutral" && "border-border bg-muted/40 text-muted-foreground",
                );
                return (
                  <li key={item.kind} data-testid={`attention-${item.kind}`}>
                    {to ? (
                      <Link to={to} className={cn(cls, "transition-opacity hover:opacity-90")}>{body}</Link>
                    ) : (
                      <div className={cls}>{body}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>

      {summary.community ? (
        <Card title={t("staffPortal.eventOverview.community.title")}>
          <EventCommunityCard community={summary.community} numLocale={numLocale} />
        </Card>
      ) : null}

      {/* Distances + money */}
      <div className="grid gap-4 lg:grid-cols-5">
        <Card
          title={t("staffPortal.eventOverview.byDistance")}
          className={finance ? "lg:col-span-3" : "lg:col-span-5"}
          action={
            can("edit") ? (
              <Link to={eventConsoleHref(eventId, "edit?tab=categories")} className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">
                {t("staffPortal.eventOverview.manageTickets")}
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            ) : null
          }
        >
          {distances.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("staffPortal.eventOverview.noTickets")}</p>
          ) : (
            <ul className="space-y-4">
              {distances.map((d) => (
                <li key={d.key} data-testid="overview-distance">
                  <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
                    <span className="font-bold">{d.label}</span>
                    <span className="text-muted-foreground">
                      <b className="text-foreground tabular-nums">{n(d.sold)}</b>
                      {d.capacity ? ` / ${n(d.capacity)}` : ""}
                      {" · "}
                      {totalSold > 0 ? `${Math.round((d.sold / totalSold) * 100)}%` : "0%"}
                      {d.stages.length > 0 ? ` · ${d.stages.map((s) => (d.stages.length > 1 ? `${s.label} ${s.sold}` : s.label)).join(" · ")}` : ""}
                    </span>
                  </div>
                  <div className="h-2.5 overflow-hidden rounded-full bg-muted" role="presentation">
                    <div className="h-full rounded-full bg-primary transition-[width] duration-700 ease-out" style={{ width: `${d.percent}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-4 text-xs text-muted-foreground">
            {distances.some((d) => d.capacity) ? t("staffPortal.eventOverview.barsCapacity") : t("staffPortal.eventOverview.barsShare")}
          </p>
        </Card>

        {finance ? (
          <Card
            title={t("staffPortal.eventOverview.money.title")}
            className="lg:col-span-2"
            testId="overview-money"
            action={
              can("cobros") ? (
                <Link to={eventConsoleHref(eventId, "cobros")} className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">
                  {t("staffPortal.eventFinance.viewDetail")}
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              ) : null
            }
          >
            <dl className="space-y-1.5 text-sm">
              <Row label={t("staffPortal.eventOverview.kpi.collected")} value={money(finance.collected_cents)} />
              <Row label={t("staffPortal.eventFinance.tribooFee")} value={`−${money(finance.triboo_fee_cents)}`} muted />
              <Row label={t("staffPortal.eventOverview.money.processing")} value={`−${money(finance.processor_fee_cents)}`} muted />
              <div className="border-t border-border pt-1.5">
                <Row label={t("staffPortal.eventFinance.net")} value={money(finance.net_cents)} strong />
              </div>
            </dl>
            {finance.by_method.length > 0 ? (
              <div className="mt-4 space-y-2">
                <div className="text-xs font-semibold text-muted-foreground">{t("staffPortal.eventOverview.money.byMethod")}</div>
                {finance.by_method.map((m) => {
                  const pct = methodTotal > 0 ? Math.round((m.amount_cents / methodTotal) * 100) : 0;
                  return (
                    <div key={m.method} data-testid={`money-method-${m.method}`}>
                      <div className="flex justify-between gap-2 text-xs">
                        <span className="font-semibold">
                          {t(`staffPortal.eventFinance.methods.${m.method}`, { defaultValue: m.method })} ·{" "}
                          {t("staffPortal.eventOverview.money.paidCount", { count: m.count, formatted: n(m.count) })}
                        </span>
                        <span className="tabular-nums text-muted-foreground">{pct}%</span>
                      </div>
                      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
                        <div className="h-full rounded-full bg-foreground/70" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : null}
          </Card>
        ) : null}
      </div>
    </div>
  );
}

function Card(props: { title: string; className?: string; action?: ReactNode; testId?: string; children: ReactNode }) {
  return (
    <section className={cn("rounded-2xl border border-border bg-card p-5", props.className)} data-testid={props.testId}>
      <div className="mb-4 flex items-center justify-between gap-2">
        <h3 className="text-base font-bold">{props.title}</h3>
        {props.action}
      </div>
      {props.children}
    </section>
  );
}

function Row({ label, value, muted, strong }: { label: string; value: string; muted?: boolean; strong?: boolean }) {
  return (
    <div className={cn("flex justify-between gap-3", muted && "text-muted-foreground", strong && "font-extrabold")}>
      <dt>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}

export function Kpi(props: {
  label: string;
  value: string;
  suffix?: string;
  hint?: string;
  highlight?: boolean;
  testId: string;
  link?: { to: string; label: string };
}) {
  return (
    <div
      className={cn("min-w-0 rounded-2xl border bg-card p-4", props.highlight ? "border-success/40 bg-success/5" : "border-border")}
      data-testid={props.testId}
    >
      <div className="text-xs font-semibold text-muted-foreground">{props.label}</div>
      <div className="mt-1 text-xl font-extrabold tabular-nums leading-tight sm:text-2xl 2xl:text-3xl">
        {props.value}
        {props.suffix ? <span className="ml-1 text-sm font-semibold text-muted-foreground">{props.suffix}</span> : null}
      </div>
      {props.hint ? <div className="mt-1 truncate text-xs text-muted-foreground">{props.hint}</div> : null}
      {props.link ? (
        <Link to={props.link.to} className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">
          {props.link.label}
          <ArrowRight className="h-3 w-3" />
        </Link>
      ) : null}
    </div>
  );
}
