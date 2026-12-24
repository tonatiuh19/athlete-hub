import { useTranslation } from "react-i18next";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Eye, Radar } from "lucide-react";
import { chartColor } from "@/lib/eventInsights";
import type { EventInsights } from "@shared/eventInsights";
import { axisTick, ChartCard, ChartTip, Funnel, gridStroke, RankBars, SectionTitle, useChartMotion, useInsightsFormat } from "./chartKit";

const K = "staffPortal.eventConsole.insights";

export default function VisitsSection({ data, fileName }: { data: EventInsights; fileName: string }) {
  const { t } = useTranslation();
  const f = useInsightsFormat();
  const motion = useChartMotion();
  const v = data.visits;
  const title = <SectionTitle icon={<Eye className="h-5 w-5" />} title={t(`${K}.sections.visits`)} note={data.group ? t(`${K}.wholeEvent`) : undefined} />;

  if (!v.since) {
    return (
      <div className="space-y-4" data-testid="insights-section-visits">
        {title}
        <div className="flex flex-col items-center rounded-2xl border border-dashed border-border bg-card/60 px-6 py-10 text-center" data-testid="insights-visits-empty">
          <Radar className="mb-3 h-8 w-8 text-primary" aria-hidden />
          <p className="font-semibold">{t(`${K}.visits.emptyTitle`)}</p>
          <p className="mt-1 max-w-md text-sm text-muted-foreground">{t(`${K}.visits.emptyBody`)}</p>
        </div>
      </div>
    );
  }

  const steps = [
    { key: "visits", label: t(`${K}.visits.visits`), value: v.total },
    { key: "visits-started", label: t(`${K}.checkout.started`), value: v.started_since },
    { key: "visits-paid", label: t(`${K}.checkout.paid`), value: v.paid_since },
  ];
  return (
    <div className="space-y-4" data-testid="insights-section-visits">
      {title}
      <div className="grid gap-4 md:grid-cols-2">
        <ChartCard id="visits-funnel" title={t(`${K}.visits.funnelTitle`)} hint={t(`${K}.visits.since`, { date: f.day(v.since) })} fileName={fileName} table={{ headers: [t(`${K}.col.step`), t(`${K}.col.total`)], rows: steps.map((s) => [s.label, s.value]) }}>
          <Funnel steps={steps} />
        </ChartCard>
        <ChartCard id="visits-daily" title={t(`${K}.visits.dailyTitle`)} hint={t(`${K}.visits.dailyHint`)} fileName={fileName} table={{ headers: [t(`${K}.col.day`), t(`${K}.visits.visits`)], rows: v.daily.map((d) => [d.date, d.visits]) }}>
          <div className="h-52">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={v.daily} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke={gridStroke} />
                <XAxis dataKey="date" tickFormatter={f.day} tick={axisTick} tickLine={false} axisLine={{ stroke: gridStroke }} minTickGap={24} />
                <YAxis tick={axisTick} tickLine={false} axisLine={false} width={36} allowDecimals={false} />
                <Tooltip cursor={{ fill: "hsl(var(--muted) / 0.5)" }} content={<ChartTip title={f.dayLong} value={f.n} />} />
                <Bar dataKey="visits" name={t(`${K}.visits.visits`)} fill={chartColor(2)} maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={motion} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>
        <ChartCard id="visits-sources" title={t(`${K}.visits.sourcesTitle`)} fileName={fileName} table={{ headers: [t(`${K}.col.source`), t(`${K}.visits.visits`)], rows: v.sources.map((s) => [t(`${K}.sources.${s.source}`), s.visits]) }}>
          <RankBars color={chartColor(2)} whole={v.total} items={v.sources.map((s) => ({ key: s.source, label: t(`${K}.sources.${s.source}`), value: s.visits }))} />
        </ChartCard>
        <ChartCard id="visits-campaigns" title={t(`${K}.visits.campaignsTitle`)} hint={t(`${K}.visits.campaignsHint`)} fileName={fileName} empty={v.campaigns.length === 0 ? t(`${K}.visits.campaignsEmpty`) : null} table={{ headers: [t(`${K}.col.campaign`), t(`${K}.visits.visits`)], rows: v.campaigns.map((c) => [c.campaign, c.visits]) }}>
          <RankBars color={chartColor(2)} whole={v.total} items={v.campaigns.map((c) => ({ key: c.campaign, label: c.campaign, value: c.visits }))} />
        </ChartCard>
      </div>
    </div>
  );
}
