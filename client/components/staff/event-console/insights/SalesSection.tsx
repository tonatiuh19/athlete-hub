import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { TrendingUp } from "lucide-react";
import SegmentedChoice from "@/components/ui/segmented-choice";
import { chartColor, groupSeries, type GroupSeries } from "@/lib/eventInsights";
import type { EventInsights } from "@shared/eventInsights";
import { axisTick, ChartCard, ChartTip, gridStroke, Legend, SectionTitle, useChartMotion, useInsightsFormat } from "./chartKit";

const K = "staffPortal.eventConsole.insights";

interface StackShape { x?: number; y?: number; width?: number; height?: number; fill?: string; payload?: Record<string, number> }

/** Rounds only the top piece of each stack and leaves a 2px gap between pieces. */
function stackPiece(series: GroupSeries[], index: number) {
  return function Piece({ x = 0, y = 0, width = 0, height = 0, fill, payload }: StackShape) {
    if (height <= 0 || width <= 0) return <g />;
    const top = !series.slice(index + 1).some((s) => (payload?.[s.key] ?? 0) > 0);
    const h = index > 0 && height > 4 ? height - 2 : height;
    const r = top ? Math.min(4, width / 2, h) : 0;
    return <path d={`M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + width - r}Q${x + width},${y} ${x + width},${y + r}V${y + h}Z`} fill={fill} />;
  };
}

export default function SalesSection({ data, fileName }: { data: EventInsights; fileName: string }) {
  const { t } = useTranslation();
  const f = useInsightsFormat();
  const motion = useChartMotion();
  const [mode, setMode] = useState<"total" | "daily">("total");
  const [cell, setCell] = useState<{ d: number; h: number } | null>(null);
  const series = useMemo(() => groupSeries(data.groups, data.group), [data.groups, data.group]);
  const nameOf = (s: GroupSeries) => s.label ?? t(`${K}.otherDistances`);
  const rows = useMemo(
    () =>
      data.daily.map((d) => ({
        date: d.date,
        cumulative: d.cumulative,
        ...Object.fromEntries(series.map((s) => [s.key, s.keys.reduce((n, k) => n + (d.by_group[k] ?? 0), 0)])),
      })),
    [data.daily, series],
  );
  // Square root scale below: the launch hour would otherwise wash out every other square.
  const heatMax = Math.max(1, ...data.heatmap.flat());
  const empty = data.totals.confirmed === 0 ? t(`${K}.empty.sales`) : null;
  const common = { data: rows, margin: { top: 22, right: 8, left: 0, bottom: 0 } };
  const axes = [
    <CartesianGrid key="grid" vertical={false} stroke={gridStroke} />,
    <XAxis key="x" dataKey="date" tickFormatter={f.day} tick={axisTick} tickLine={false} axisLine={{ stroke: gridStroke }} minTickGap={24} />,
    <YAxis key="y" tick={axisTick} tickLine={false} axisLine={false} width={36} allowDecimals={false} />,
    ...data.stage_changes.map((s) => (
      <ReferenceLine key={s.date} x={s.date} stroke="hsl(var(--foreground))" strokeOpacity={0.5} strokeDasharray="4 4" label={{ value: s.label, position: "top", fontSize: 11, fill: "hsl(var(--foreground))" }} />
    )),
  ];

  return (
    <div className="space-y-4" data-testid="insights-section-sales">
      <SectionTitle icon={<TrendingUp className="h-5 w-5" />} title={t(`${K}.sections.sales`)} />
      <ChartCard
        id="sales"
        title={t(`${K}.sales.title`)}
        hint={data.stage_changes.length > 0 ? t(`${K}.sales.hintStages`) : t(`${K}.sales.hint`)}
        fileName={fileName}
        empty={empty}
        table={{
          headers: [t(`${K}.col.day`), ...series.map(nameOf), t(`${K}.col.dayTotal`), t(`${K}.col.cumulative`)],
          rows: data.daily.map((d, i) => [d.date, ...series.map((s) => Number((rows[i] as Record<string, unknown>)[s.key])), d.count, d.cumulative]),
        }}
        action={
          <SegmentedChoice<"total" | "daily">
            aria-label={t(`${K}.sales.title`)}
            className="w-full max-w-xs"
            value={mode}
            onChange={setMode}
            options={[
              { value: "total", label: t(`${K}.sales.cumulative`) },
              { value: "daily", label: t(`${K}.sales.daily`) },
            ]}
          />
        }
      >
        <div className="h-64 sm:h-72">
          <ResponsiveContainer width="100%" height="100%">
            {mode === "total" ? (
              <AreaChart {...common}>
                <defs>
                  <linearGradient id="insights-area" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={chartColor(1)} stopOpacity={0.35} />
                    <stop offset="100%" stopColor={chartColor(1)} stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                {axes}
                <Tooltip content={<ChartTip title={f.dayLong} value={f.n} />} cursor={{ stroke: "hsl(var(--muted-foreground))" }} />
                <Area type="monotone" dataKey="cumulative" name={t(`${K}.col.cumulative`)} stroke={chartColor(1)} fill="url(#insights-area)" strokeWidth={2} dot={rows.length < 3} activeDot={{ r: 5, stroke: "hsl(var(--card))", strokeWidth: 2 }} isAnimationActive={motion} />
              </AreaChart>
            ) : (
              <BarChart {...common}>
                {axes}
                <Tooltip content={<ChartTip title={f.dayLong} value={f.n} total={t(`${K}.col.total`)} />} cursor={{ fill: "hsl(var(--muted) / 0.5)" }} />
                {series.map((s, i) => (
                  <Bar key={s.key} dataKey={s.key} name={nameOf(s)} stackId="d" fill={s.color} maxBarSize={24} shape={stackPiece(series, i)} isAnimationActive={motion} />
                ))}
              </BarChart>
            )}
          </ResponsiveContainer>
        </div>
        {mode === "daily" ? <Legend items={series.map((s) => ({ label: nameOf(s), color: s.color }))} /> : null}
      </ChartCard>

      <div className="grid gap-4 xl:grid-cols-2">
        <ChartCard
          id="heatmap"
          title={t(`${K}.heatmap.title`)}
          hint={t(`${K}.heatmap.hint`)}
          fileName={fileName}
          empty={empty}
          table={{
            headers: [t(`${K}.col.hour`), ...data.heatmap.map((_, d) => f.weekday(d))],
            rows: Array.from({ length: 24 }, (_, h) => [f.hour(h), ...data.heatmap.map((r) => r[h])]),
          }}
        >
          <p className="mb-2 min-h-5 text-sm" aria-live="polite" data-testid="heatmap-readout">
            {cell ? (
              <>
                <span className="inline-block font-semibold first-letter:uppercase">{f.weekday(cell.d, "long")}</span>, {f.hour(cell.h)} – {f.hour(cell.h + 1)}:{" "}
                <span className="font-semibold tabular-nums">{t(`${K}.runners`, { count: data.heatmap[cell.d][cell.h] })}</span>
              </>
            ) : (
              <span className="text-muted-foreground">{t(`${K}.heatmap.tapHint`)}</span>
            )}
          </p>
          <div className="space-y-0.5" onMouseLeave={() => setCell(null)}>
            {data.heatmap.map((row, d) => (
              <div key={d} className="flex items-center gap-1.5">
                <span className="w-8 shrink-0 text-xs capitalize text-muted-foreground">{f.weekday(d)}</span>
                <div className="grid flex-1 gap-px sm:gap-0.5" style={{ gridTemplateColumns: "repeat(24, minmax(0, 1fr))" }}>
                  {row.map((n, h) => (
                    <div
                      key={h}
                      onMouseEnter={() => setCell({ d, h })}
                      onClick={() => setCell({ d, h })}
                      className="h-6 rounded-[3px] hover:ring-2 hover:ring-foreground/60"
                      style={{ background: n ? chartColor(1, Math.round((0.12 + 0.88 * Math.sqrt(n / heatMax)) * 100) / 100) : "hsl(var(--muted) / 0.5)" }}
                    />
                  ))}
                </div>
              </div>
            ))}
            <div className="flex gap-1.5 pt-1" aria-hidden>
              <span className="w-8 shrink-0" />
              <div className="flex flex-1 justify-between text-[11px] text-muted-foreground">
                {[0, 6, 12, 18, 23].map((h) => <span key={h}>{f.hour(h)}</span>)}
              </div>
            </div>
          </div>
        </ChartCard>

        <ChartCard
          id="distances"
          title={t(`${K}.distances.title`)}
          hint={t(`${K}.distances.hint`)}
          fileName={fileName}
          empty={data.by_group.length === 0 ? t(`${K}.empty.sales`) : null}
          table={{
            headers: [t(`${K}.col.distance`), t(`${K}.col.stage`), t(`${K}.col.price`), t(`${K}.col.runners`)],
            rows: data.by_group.flatMap((g) => g.stages.map((s) => [g.label, s.label ?? "—", { text: f.money(s.price_cents), raw: s.price_cents / 100 }, s.count])),
          }}
        >
          <ul className="space-y-5">
            {data.by_group.map((g) => {
              const color = groupSeries(data.groups, g.key)[0].color;
              const max = Math.max(1, ...data.by_group.map((x) => x.count));
              return (
                <li key={g.key}>
                  <div className="mb-1.5 flex items-baseline justify-between gap-3">
                    <span className="min-w-0 truncate font-semibold">{g.label}</span>
                    <span className="shrink-0 text-lg font-extrabold tabular-nums">{f.n(g.count)}</span>
                  </div>
                  <div className="h-5 overflow-hidden rounded-md bg-muted/50" aria-hidden>
                    <div className="flex h-full gap-0.5" style={{ width: `${(g.count / max) * 100}%` }}>
                      {g.stages.map((s, i) =>
                        s.count > 0 ? <div key={i} className="min-w-[3px]" style={{ flexGrow: s.count, flexBasis: 0, background: color, opacity: Math.max(0.35, 1 - i * 0.3) }} /> : null,
                      )}
                    </div>
                  </div>
                  <p className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                    {g.stages.map((s, i) => (
                      <span key={i}>
                        {s.label ? `${s.label} ` : ""}{f.money(s.price_cents)}: <strong className="font-semibold tabular-nums text-foreground">{f.n(s.count)}</strong>
                      </span>
                    ))}
                  </p>
                </li>
              );
            })}
          </ul>
        </ChartCard>
      </div>
    </div>
  );
}
