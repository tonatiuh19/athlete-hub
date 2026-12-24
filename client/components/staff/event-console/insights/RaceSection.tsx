import { useTranslation } from "react-i18next";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Flag } from "lucide-react";
import { chartColor, share } from "@/lib/eventInsights";
import type { EventInsights } from "@shared/eventInsights";
import { axisTick, ChartCard, ChartTip, gridStroke, SectionTitle, useChartMotion, useInsightsFormat } from "./chartKit";

const K = "staffPortal.eventConsole.insights";
const RING = 2 * Math.PI * 52;

function CheckinRing({ checked, total }: { checked: number; total: number }) {
  const { t } = useTranslation();
  const f = useInsightsFormat();
  const p = share(checked, total);
  return (
    <div className="flex items-center gap-5">
      <svg viewBox="0 0 120 120" className="h-28 w-28 shrink-0 -rotate-90" role="img" aria-label={f.pct(p)}>
        <circle cx="60" cy="60" r="52" fill="none" stroke="hsl(var(--muted))" strokeWidth="10" />
        {checked > 0 ? <circle cx="60" cy="60" r="52" fill="none" stroke={chartColor(3)} strokeWidth="10" strokeLinecap="round" strokeDasharray={`${RING * p} ${RING}`} /> : null}
        <text x="60" y="60" transform="rotate(90 60 60)" textAnchor="middle" dominantBaseline="central" fontSize="24" fontWeight="800" fill="hsl(var(--foreground))">{f.pct(p)}</text>
      </svg>
      <div>
        <p className="text-2xl font-extrabold tabular-nums">{f.n(checked)} <span className="text-sm font-semibold text-muted-foreground">/ {f.n(total)}</span></p>
        <p className="text-sm text-muted-foreground">{t(`${K}.checkin.arrived`)}</p>
      </div>
    </div>
  );
}

export default function RaceSection({ data, fileName }: { data: EventInsights; fileName: string }) {
  const { t } = useTranslation();
  const f = useInsightsFormat();
  const motion = useChartMotion();
  const s = data.shirts;
  const at = (cut: string, size: string) => s.cells.find((c) => c.cut === cut && c.size === size)?.count ?? 0;
  const cutName = (cut: string) => cut || t(`${K}.shirts.noCut`);
  const maxCell = Math.max(1, ...s.cells.map((c) => c.count));
  const sizeTotal = (size: string) => s.cuts.reduce((n, c) => n + at(c, size), 0);
  const cutTotal = (cut: string) => s.sizes.reduce((n, z) => n + at(cut, z), 0);
  const all = s.cells.reduce((n, c) => n + c.count, 0);
  const bloodMax = Math.max(1, ...data.blood.types.map((b) => b.count));
  const none = data.totals.confirmed === 0 ? t(`${K}.empty.people`) : null;

  return (
    <div className="space-y-4" data-testid="insights-section-race">
      <SectionTitle icon={<Flag className="h-5 w-5" />} title={t(`${K}.sections.race`)} />
      <div className="grid gap-4 xl:grid-cols-2">
        {s.asked ? (
          <ChartCard
            id="shirts"
            title={t(`${K}.shirts.title`)}
            hint={s.unknown > 0 ? t(`${K}.shirts.unknown`, { count: s.unknown }) : t(`${K}.shirts.hint`)}
            fileName={fileName}
            empty={none ?? (all === 0 ? t(`${K}.empty.shirts`) : null)}
            table={{
              headers: [t(`${K}.col.cut`), ...s.sizes, t(`${K}.col.total`)],
              rows: [...s.cuts.map((c) => [cutName(c), ...s.sizes.map((z) => at(c, z)), cutTotal(c)]), [t(`${K}.col.total`), ...s.sizes.map(sizeTotal), all]],
            }}
          >
            <div className="overflow-x-auto">
              <table className="w-full min-w-[20rem] border-separate border-spacing-1 text-center text-sm">
                <thead>
                  <tr className="text-xs text-muted-foreground">
                    <th />
                    {s.sizes.map((z) => <th key={z} scope="col" className="font-semibold">{z}</th>)}
                    <th scope="col" className="font-semibold">{t(`${K}.col.total`)}</th>
                  </tr>
                </thead>
                <tbody className="tabular-nums">
                  {s.cuts.map((c) => (
                    <tr key={c}>
                      <th scope="row" className="pr-1 text-left text-xs font-semibold">{cutName(c)}</th>
                      {s.sizes.map((z) => {
                        const n = at(c, z);
                        const a = Math.round((0.12 + 0.88 * (n / maxCell)) * 100) / 100;
                        return (
                          <td key={z} className={`h-11 rounded-md font-semibold ${a > 0.75 ? "text-triboo-black" : n ? "" : "text-muted-foreground"}`} style={{ background: n ? chartColor(1, a) : "hsl(var(--muted) / 0.5)" }}>
                            {f.n(n)}
                          </td>
                        );
                      })}
                      <td className="font-extrabold">{f.n(cutTotal(c))}</td>
                    </tr>
                  ))}
                  {s.cuts.length > 1 ? (
                    <tr>
                      <th scope="row" className="text-left text-xs font-semibold">{t(`${K}.col.total`)}</th>
                      {s.sizes.map((z) => <td key={z} className="py-1 font-extrabold">{f.n(sizeTotal(z))}</td>)}
                      <td className="font-extrabold">{f.n(all)}</td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </ChartCard>
        ) : null}
        {data.blood.asked ? (
          <ChartCard
            id="blood"
            title={t(`${K}.blood.title`)}
            hint={t(`${K}.blood.hint`)}
            fileName={fileName}
            empty={none ?? (data.blood.types.length === 0 ? t(`${K}.empty.blood`) : null)}
            table={{ headers: [t(`${K}.col.type`), t(`${K}.col.runners`)], rows: data.blood.types.map((b) => [b.name, b.count]) }}
          >
            <ul className="grid grid-cols-4 gap-2">
              {data.blood.types.map((b) => (
                <li key={b.name} className="relative flex min-w-0 flex-col items-center overflow-hidden rounded-xl border border-border px-1 pb-3 pt-3">
                  <span className="max-w-full truncate text-sm font-semibold" title={b.name}>{b.name}</span>
                  <span className="text-xl font-extrabold tabular-nums">{f.n(b.count)}</span>
                  <span aria-hidden className="absolute inset-x-0 bottom-0 h-1 bg-muted">
                    <span className="block h-full" style={{ width: `${(b.count / bloodMax) * 100}%`, background: chartColor(1) }} />
                  </span>
                </li>
              ))}
            </ul>
          </ChartCard>
        ) : null}
        <ChartCard
          id="checkin"
          title={t(`${K}.checkin.title`)}
          hint={data.checkin.checked === 0 ? t(`${K}.checkin.notYet`) : undefined}
          fileName={fileName}
          className="xl:col-span-2"
          empty={none}
          table={{ headers: [t(`${K}.col.hour`), t(`${K}.col.runners`)], rows: data.checkin.by_hour.map((h) => [f.hour(h.hour), h.count]) }}
        >
          <div className="grid items-center gap-6 md:grid-cols-[auto_1fr]">
            <CheckinRing checked={data.checkin.checked} total={data.checkin.total} />
            {data.checkin.by_hour.length > 0 ? (
              <div className="h-44">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.checkin.by_hour} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid vertical={false} stroke={gridStroke} />
                    <XAxis dataKey="hour" tickFormatter={f.hour} tick={axisTick} tickLine={false} axisLine={{ stroke: gridStroke }} />
                    <YAxis tick={axisTick} tickLine={false} axisLine={false} width={36} allowDecimals={false} />
                    <Tooltip cursor={{ fill: "hsl(var(--muted) / 0.5)" }} content={<ChartTip title={(h) => f.hour(Number(h))} value={f.n} />} />
                    <Bar dataKey="count" name={t(`${K}.col.runners`)} fill={chartColor(3)} maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={motion} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : null}
          </div>
        </ChartCard>
      </div>
    </div>
  );
}
