import { useEffect } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { BarChart3, Handshake, RefreshCw } from "lucide-react";
import MetaHelmet from "@/components/MetaHelmet";
import { useEventConsoleRequired } from "@/components/staff/event-console/EventConsoleContext";
import EventConsoleSectionHeader from "@/components/staff/event-console/EventConsoleSectionHeader";
import { Kpi } from "@/components/staff/event-console/EventOverviewDashboard";
import SponsorAnalyticsPanel from "@/components/staff/SponsorAnalyticsPanel";
import AudienceSection from "@/components/staff/event-console/insights/AudienceSection";
import HighlightsStrip from "@/components/staff/event-console/insights/HighlightsStrip";
import MoneySection from "@/components/staff/event-console/insights/MoneySection";
import RaceSection from "@/components/staff/event-console/insights/RaceSection";
import SalesSection from "@/components/staff/event-console/insights/SalesSection";
import VisitsSection from "@/components/staff/event-console/insights/VisitsSection";
import { SectionTitle, useInsightsFormat } from "@/components/staff/event-console/insights/chartKit";
import { StaffChartSkeleton, StaffStatsCardsSkeleton } from "@/components/staff/skeletons/StaffSkeletons";
import { Button } from "@/components/ui/button";
import { useEnsureStaffEventDetail } from "@/hooks/useEnsureStaffEventDetail";
import { share } from "@/lib/eventInsights";
import { cn } from "@/lib/utils";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { fetchEventInsights } from "@/store/slices/eventInsightsSlice";
import type { StaffRole } from "@shared/api";
import type { EventInsights } from "@shared/eventInsights";

const K = "staffPortal.eventConsole.insights";

function KpiStrip({ data }: { data: EventInsights }) {
  const { t } = useTranslation();
  const f = useInsightsFormat();
  const { totals, checkout, gender } = data;
  const known = gender.female + gender.male + gender.other;
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-6">
      <Kpi testId="insights-kpi-confirmed" label={t(`${K}.kpi.confirmed`)} value={f.n(totals.confirmed)} hint={t(`${K}.kpi.today`, { count: totals.today })} />
      <Kpi testId="insights-kpi-week" label={t(`${K}.kpi.week`)} value={f.n(totals.last7)} hint={t(`${K}.kpi.weekHint`, { count: totals.prev7 })} />
      <Kpi testId="insights-kpi-best" label={t(`${K}.kpi.best`)} value={totals.best_day ? f.n(totals.best_day.count) : "—"} hint={totals.best_day ? f.day(totals.best_day.date) : undefined} />
      <Kpi testId="insights-kpi-net" label={t(`${K}.kpi.net`)} value={f.money(data.money.net_cents)} hint={t(`${K}.kpi.netHint`)} />
      <Kpi testId="insights-kpi-conversion" label={t(`${K}.kpi.conversion`)} value={checkout.started > 0 ? f.pct(share(checkout.paid, checkout.started)) : "—"} hint={data.group ? t(`${K}.wholeEvent`) : t(`${K}.kpi.conversionHint`, { paid: f.n(checkout.paid), started: f.n(checkout.started) })} />
      <Kpi testId="insights-kpi-age" label={t(`${K}.kpi.age`)} value={data.average_age != null ? f.n(data.average_age) : "—"} hint={known > 0 ? t(`${K}.kpi.women`, { pct: f.pct(share(gender.female, known)) }) : undefined} />
    </div>
  );
}

export default function EventConsoleInsights() {
  const { t, i18n } = useTranslation();
  const dispatch = useAppDispatch();
  const { eventId } = useEventConsoleRequired();
  const { role } = useAppSelector((s) => s.staffAuth);
  const { event } = useEnsureStaffEventDetail(eventId);
  const insights = useAppSelector((s) => s.eventInsights);
  const [params, setParams] = useSearchParams();
  const group = params.get("distancia");
  const staffRole: StaffRole = role === "admin" ? "admin" : "organizer";

  useEffect(() => {
    void dispatch(fetchEventInsights({ eventId, role: staffRole, group }));
  }, [dispatch, eventId, staffRole, group]);

  const data = insights.eventId === eventId ? insights.data : null;
  const reload = () => void dispatch(fetchEventInsights({ eventId, role: staffRole, group }));
  const pick = (key: string | null) =>
    setParams((p) => {
      const next = new URLSearchParams(p);
      if (key) next.set("distancia", key);
      else next.delete("distancia");
      return next;
    }, { replace: true });
  const fileName = `${event?.slug ?? `event-${eventId}`}${data?.group ? `-${data.group.replace(/[^\p{L}\p{N}]+/gu, "-")}` : ""}`;

  return (
    <div className="space-y-6 animate-slide-up">
      <MetaHelmet title={t(`${K}.title`)} />
      <EventConsoleSectionHeader
        title={t(`${K}.title`)}
        subdomain={event?.subdomain}
        subdomainLive={event?.status === "published" || event?.status === "completed"}
        actions={
          <Button asChild variant="outline" size="sm">
            <Link to="/staff/analytics">
              <BarChart3 className="mr-2 h-4 w-4" />
              {t(`${K}.orgAnalytics`)}
            </Link>
          </Button>
        }
      />

      {insights.error && !insights.loading ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-destructive/40 bg-destructive/5 p-4 text-sm" data-testid="insights-error">
          <span>{t(`${K}.errors.${insights.error}`)}</span>
          {insights.error === "failed" ? <Button size="sm" variant="outline" onClick={reload}>{t(`${K}.retry`)}</Button> : null}
        </div>
      ) : null}

      {!data ? (
        insights.error ? null : (
          <div className="space-y-6" aria-busy="true" data-testid="insights-loading">
            <StaffStatsCardsSkeleton count={6} className="lg:grid-cols-3 2xl:grid-cols-6" />
            <StaffChartSkeleton />
            <StaffChartSkeleton />
          </div>
        )
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            {data.groups.length > 1 ? (
              <div role="group" aria-label={t(`${K}.filterLabel`)} className="-mx-1 flex max-w-full gap-2 overflow-x-auto px-1 py-1" data-testid="insights-filter">
                {[{ key: null as string | null, label: t(`${K}.allDistances`) }, ...data.groups].map((g) => {
                  const on = data.group === g.key;
                  return (
                    <button
                      key={g.key ?? "all"}
                      type="button"
                      aria-pressed={on}
                      onClick={() => pick(g.key)}
                      className={cn(
                        "min-h-10 shrink-0 rounded-full border px-4 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        on ? "border-foreground bg-foreground text-background" : "border-border bg-card hover:bg-muted/60",
                      )}
                    >
                      {g.label}
                    </button>
                  );
                })}
              </div>
            ) : <span />}
            <div className="flex items-center gap-1 text-xs text-muted-foreground">
              {t(`${K}.updated`, { time: new Date(data.generated_at).toLocaleTimeString(i18n.language, { hour: "numeric", minute: "2-digit" }) })}
              <Button type="button" variant="ghost" size="icon" className="h-10 w-10 hover:bg-muted hover:text-foreground" aria-label={t(`${K}.refresh`)} title={t(`${K}.refresh`)} disabled={insights.loading} onClick={reload}>
                <RefreshCw className={cn("h-4 w-4", insights.loading && "animate-spin motion-reduce:animate-none")} />
              </Button>
            </div>
          </div>

          <div className={cn("space-y-6 transition-opacity", insights.loading && "opacity-60")} aria-busy={insights.loading} data-testid="insights-content" data-group={data.group ?? "all"}>
            <KpiStrip data={data} />
            <HighlightsStrip data={data} />
            <SalesSection data={data} fileName={fileName} />
            <AudienceSection data={data} fileName={fileName} />
            <MoneySection data={data} fileName={fileName} />
            <VisitsSection data={data} fileName={fileName} />
            <RaceSection data={data} fileName={fileName} />
            {data.sponsor_count > 0 ? (
              <div className="space-y-4" data-testid="insights-section-sponsors">
                <SectionTitle icon={<Handshake className="h-5 w-5" />} title={t(`${K}.sections.sponsors`)} />
                <div className="rounded-2xl border border-border bg-card p-4 md:p-6">
                  <SponsorAnalyticsPanel eventId={eventId} role={staffRole} />
                </div>
              </div>
            ) : null}
          </div>
        </>
      )}
    </div>
  );
}
