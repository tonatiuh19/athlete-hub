import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Bar, BarChart, CartesianGrid, Cell, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Wallet } from "lucide-react";
import { chartColor, groupSeries } from "@/lib/eventInsights";
import type { EventInsights } from "@shared/eventInsights";
import { axisTick, ChartCard, ChartTip, Funnel, gridStroke, RankBars, SectionTitle, SplitBar, useChartMotion, useInsightsFormat } from "./chartKit";

const K = "staffPortal.eventConsole.insights";
const METHOD_KEYS = ["card", "oxxo", "customer_balance", "mercadopago", "manual"];

export default function MoneySection({ data, fileName }: { data: EventInsights; fileName: string }) {
  const { t } = useTranslation();
  const f = useInsightsFormat();
  const motion = useChartMotion();
  const m = data.money;
  const cash = (cents: number) => ({ text: f.money(cents), raw: cents / 100 });
  const noMoney = m.paid_cents === 0 ? t(`${K}.empty.money`) : null;
  const methodLabel = (k: string) => t(`${K}.methods.${METHOD_KEYS.includes(k) ? k : "other"}`);

  // Each step starts where the previous one ended.
  const steps = useMemo(() => {
    const collected = m.paid_cents - m.refunded_cents;
    return [
      { key: "paid", range: [0, m.paid_cents], amount: m.paid_cents, color: chartColor(2) },
      { key: "refunded", range: [collected, m.paid_cents], amount: -m.refunded_cents, color: chartColor(4) },
      { key: "fees", range: [m.net_cents, collected], amount: -m.fees_cents, color: chartColor(4) },
      { key: "net", range: [0, m.net_cents], amount: m.net_cents, color: chartColor(3) },
    ].filter((s) => s.key !== "refunded" || s.amount !== 0);
  }, [m]);
  const waterfall = steps.map((s) => ({ ...s, label: t(`${K}.money.${s.key}`), text: f.moneyShort(s.amount) }));

  const c = data.checkout;
  const noCheckout = c.started === 0 ? t(`${K}.empty.checkout`) : null;

  return (
    <div className="space-y-4" data-testid="insights-section-money">
      <SectionTitle icon={<Wallet className="h-5 w-5" />} title={t(`${K}.sections.money`)} note={t(`${K}.money.currency`)} />
      <div className="grid gap-4 xl:grid-cols-2">
        <ChartCard
          id="waterfall"
          title={t(`${K}.money.title`)}
          hint={t(`${K}.money.hint`)}
          fileName={fileName}
          empty={noMoney}
          table={{ headers: [t(`${K}.col.concept`), t(`${K}.col.amount`)], rows: waterfall.map((s) => [s.label, cash(s.amount)]) }}
        >
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={waterfall} margin={{ top: 22, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke={gridStroke} />
                <XAxis dataKey="label" tick={axisTick} tickLine={false} axisLine={{ stroke: gridStroke }} interval={0} />
                <YAxis tick={axisTick} tickLine={false} axisLine={false} width={52} tickFormatter={f.moneyShort} />
                <Tooltip
                  cursor={{ fill: "hsl(var(--muted) / 0.5)" }}
                  content={({ active, payload }) => {
                    const s = payload?.[0]?.payload as (typeof waterfall)[number] | undefined;
                    return active && s ? (
                      <div className="rounded-xl border border-border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-lg">
                        <p className="text-muted-foreground">{s.label}</p>
                        <p className="font-semibold tabular-nums">{f.money(s.amount)}</p>
                      </div>
                    ) : null;
                  }}
                />
                <Bar dataKey="range" maxBarSize={56} radius={4} minPointSize={3} isAnimationActive={motion}>
                  {waterfall.map((s) => <Cell key={s.key} fill={s.color} />)}
                  <LabelList dataKey="text" position="top" fontSize={12} fontWeight={700} fill="hsl(var(--foreground))" />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <p className="mt-3 text-sm">
            {t(`${K}.money.netLine`)} <strong className="tabular-nums" data-testid="insights-net-exact">{f.money(m.net_cents)}</strong>
          </p>
        </ChartCard>
        <ChartCard
          id="net-daily"
          title={t(`${K}.netDaily.title`)}
          hint={t(`${K}.netDaily.hint`)}
          fileName={fileName}
          empty={noMoney}
          table={{ headers: [t(`${K}.col.day`), t(`${K}.col.net`)], rows: data.daily.map((d) => [d.date, cash(d.net_cents)]) }}
        >
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.daily} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke={gridStroke} />
                <XAxis dataKey="date" tickFormatter={f.day} tick={axisTick} tickLine={false} axisLine={{ stroke: gridStroke }} minTickGap={24} />
                <YAxis tick={axisTick} tickLine={false} axisLine={false} width={52} tickFormatter={f.moneyShort} />
                <Tooltip cursor={{ fill: "hsl(var(--muted) / 0.5)" }} content={<ChartTip title={f.dayLong} value={f.money} />} />
                <Bar dataKey="net_cents" name={t(`${K}.col.net`)} fill={chartColor(3)} maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={motion} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <ChartCard
          id="net-distance"
          title={t(`${K}.netDistance.title`)}
          fileName={fileName}
          empty={noMoney}
          table={{ headers: [t(`${K}.col.distance`), t(`${K}.col.net`)], rows: m.by_group.map((g) => [g.label, cash(g.net_cents)]) }}
        >
          <RankBars
            whole={m.net_cents > 0 ? m.net_cents : undefined}
            items={m.by_group.map((g) => ({ key: g.key, label: g.label, value: Math.max(0, g.net_cents), text: f.money(g.net_cents), color: groupSeries(data.groups, g.key)[0].color }))}
          />
        </ChartCard>
        <ChartCard
          id="methods"
          title={t(`${K}.methods.title`)}
          hint={t(`${K}.methods.hint`)}
          fileName={fileName}
          empty={noMoney}
          table={{ headers: [t(`${K}.col.method`), t(`${K}.col.registrations`), t(`${K}.col.paid`)], rows: m.by_method.map((x) => [methodLabel(x.method), x.count, cash(x.paid_cents)]) }}
        >
          <RankBars
            whole={m.paid_cents}
            color={chartColor(2)}
            items={m.by_method.map((x) => ({ key: x.method, label: methodLabel(x.method), value: x.paid_cents, text: f.money(x.paid_cents), note: t(`${K}.methods.count`, { count: x.count }) }))}
          />
        </ChartCard>
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <ChartCard
          id="checkout"
          title={t(`${K}.checkout.title`)}
          hint={data.group ? t(`${K}.wholeEvent`) : t(`${K}.checkout.hint`)}
          fileName={fileName}
          empty={noCheckout}
          table={{ headers: [t(`${K}.col.step`), t(`${K}.col.people`)], rows: [[t(`${K}.checkout.started`), c.started], [t(`${K}.checkout.paid`), c.paid]] }}
        >
          <Funnel steps={[{ key: "started", label: t(`${K}.checkout.started`), value: c.started }, { key: "paid", label: t(`${K}.checkout.paid`), value: c.paid }]} />
        </ChartCard>
        <ChartCard
          id="unpaid"
          title={t(`${K}.unpaid.title`)}
          hint={data.group ? t(`${K}.wholeEvent`) : t(`${K}.unpaid.hint`)}
          fileName={fileName}
          empty={noCheckout ?? (c.voucher_open + c.not_finished === 0 ? t(`${K}.empty.unpaid`) : null)}
          table={{ headers: [t(`${K}.col.status`), t(`${K}.col.people`)], rows: [[t(`${K}.unpaid.voucher`), c.voucher_open], [t(`${K}.unpaid.unfinished`), c.not_finished]] }}
        >
          <SplitBar
            parts={[
              { key: "voucher", label: t(`${K}.unpaid.voucher`), value: c.voucher_open, color: chartColor(2) },
              { key: "unfinished", label: t(`${K}.unpaid.unfinished`), value: c.not_finished, color: chartColor(4) },
            ]}
          />
        </ChartCard>
        <ChartCard
          id="failures"
          title={t(`${K}.failures.title`)}
          hint={data.group ? t(`${K}.wholeEvent`) : t(`${K}.failures.hint`)}
          fileName={fileName}
          className="md:col-span-2 xl:col-span-1"
          empty={noCheckout ?? (c.failures.length === 0 ? t(`${K}.empty.failures`) : null)}
          table={{ headers: [t(`${K}.col.reason`), t(`${K}.col.failed`)], rows: c.failures.map((x) => [t(`${K}.failures.${x.reason}`), x.count]) }}
        >
          <RankBars color={chartColor(4)} items={c.failures.map((x) => ({ key: x.reason, label: t(`${K}.failures.${x.reason}`), value: x.count }))} />
        </ChartCard>
      </div>
    </div>
  );
}
