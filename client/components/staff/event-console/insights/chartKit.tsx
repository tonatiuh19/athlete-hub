import { useId, useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { BarChart3, Download, Table2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { chartColor, share } from "@/lib/eventInsights";
import { cn } from "@/lib/utils";
import { getNumberLocale } from "@/utils/dateLocale";
import { formatMoneyCents } from "@/utils/eventFormat";
import { downloadCsv } from "@/utils/exportCsv";

/** Shared pieces of the Estadísticas charts: card with table view + CSV, tooltip, legend, bars. */

export function useInsightsFormat() {
  const { i18n } = useTranslation();
  const locale = getNumberLocale(i18n.language);
  return useMemo(() => {
    const dateFmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, { ...o, timeZone: "UTC" });
    const at = (date: string) => new Date(`${date}T00:00:00Z`);
    const short = dateFmt({ day: "numeric", month: "short" });
    const long = dateFmt({ weekday: "long", day: "numeric", month: "long" });
    const hour = dateFmt({ hour: "numeric", hour12: true });
    const wdShort = dateFmt({ weekday: "short" });
    const wdLong = dateFmt({ weekday: "long" });
    return {
      n: (v: number) => v.toLocaleString(locale, { maximumFractionDigits: 1 }),
      pct: (v: number) => v.toLocaleString(locale, { style: "percent", maximumFractionDigits: v > 0 && v < 0.1 ? 1 : 0 }),
      money: (cents: number) => `${cents < 0 ? "−" : ""}$${formatMoneyCents(Math.abs(cents), locale)}`,
      /** Axis ticks: "$50 k". */
      moneyShort: (cents: number) =>
        `${cents < 0 ? "−" : ""}$${(Math.abs(cents) / 100).toLocaleString(locale, { notation: "compact", maximumFractionDigits: 1 })}`,
      day: (d: string) => short.format(at(d)),
      dayLong: (d: string) => long.format(at(d)),
      hour: (h: number) => hour.format(new Date(Date.UTC(2024, 0, 1, h % 24))),
      /** 0 = Monday. */
      weekday: (i: number, style: "short" | "long" = "short") => (style === "short" ? wdShort : wdLong).format(new Date(Date.UTC(2024, 0, 1 + i))),
    };
  }, [locale]);
}

export function useChartMotion(): boolean {
  return useMemo(() => typeof window !== "undefined" && !window.matchMedia("(prefers-reduced-motion: reduce)").matches, []);
}

/** `raw` goes to the CSV, `text` to the screen. */
export type Cell = string | number | { text: string; raw: number };
export interface ChartTable {
  headers: string[];
  rows: Cell[][];
}

export function ChartCard(props: {
  id: string;
  title: string;
  hint?: ReactNode;
  table: ChartTable;
  /** Prefix for the CSV name. */
  fileName: string;
  action?: ReactNode;
  className?: string;
  empty?: string | null;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const f = useInsightsFormat();
  const headingId = useId();
  const [showTable, setShowTable] = useState(false);
  const text = (c: Cell) => (typeof c === "number" ? f.n(c) : typeof c === "string" ? c : c.text);
  const raw = (c: Cell) => String(typeof c === "object" ? c.raw : c);

  return (
    <section
      aria-labelledby={headingId}
      data-testid={`insights-${props.id}`}
      className={cn("flex min-w-0 flex-col rounded-2xl border border-border bg-card p-4 sm:p-5", props.className)}
    >
      <div className="mb-4 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 id={headingId} className="text-base font-bold leading-snug">{props.title}</h3>
          {props.hint ? <p className="mt-0.5 text-xs text-muted-foreground">{props.hint}</p> : null}
        </div>
        {props.empty ? null : (
          <div className="flex shrink-0 items-center">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-9 w-9 text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-pressed={showTable}
              aria-label={showTable ? t("staffPortal.eventConsole.insights.viewChart") : t("staffPortal.eventConsole.insights.viewTable")}
              title={showTable ? t("staffPortal.eventConsole.insights.viewChart") : t("staffPortal.eventConsole.insights.viewTable")}
              data-testid={`insights-${props.id}-table-toggle`}
              onClick={() => setShowTable((v) => !v)}
            >
              {showTable ? <BarChart3 className="h-4 w-4" /> : <Table2 className="h-4 w-4" />}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-9 w-9 text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label={t("staffPortal.eventConsole.insights.downloadCsv")}
              title={t("staffPortal.eventConsole.insights.downloadCsv")}
              data-testid={`insights-${props.id}-csv`}
              onClick={() => downloadCsv(`${props.fileName}-${props.id}.csv`, props.table.headers, props.table.rows.map((r) => r.map(raw)))}
            >
              <Download className="h-4 w-4" />
            </Button>
          </div>
        )}
      </div>
      {props.empty ? (
        <p className="flex flex-1 items-center justify-center rounded-xl bg-muted/40 px-4 py-8 text-center text-sm text-muted-foreground">{props.empty}</p>
      ) : showTable ? (
        <div className="max-h-96 overflow-auto animate-in fade-in" data-testid={`insights-${props.id}-table`}>
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-card">
              <tr className="border-b border-border text-left text-xs text-muted-foreground">
                {props.table.headers.map((h, i) => (
                  <th key={`${h}-${i}`} scope="col" className={cn("whitespace-nowrap py-2 pr-4 font-semibold", i > 0 && "text-right")}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {props.table.rows.map((r, i) => (
                <tr key={i} className="border-b border-border/50 last:border-0">
                  {r.map((c, j) => (
                    <td key={j} className={cn("whitespace-nowrap py-1.5 pr-4", j > 0 && "text-right tabular-nums")}>{text(c)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="flex min-w-0 flex-1 flex-col animate-in fade-in">
          {props.action ? <div className="mb-3">{props.action}</div> : null}
          {props.children}
        </div>
      )}
    </section>
  );
}

export function Legend({ items }: { items: Array<{ label: string; color: string }> }) {
  if (items.length < 2) return null;
  return (
    <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-1.5">
          <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: i.color }} />
          {i.label}
        </li>
      ))}
    </ul>
  );
}

interface TipEntry { name?: string | number; value?: number | string; color?: string; fill?: string; dataKey?: string | number }

/** Recharts tooltip in our tokens. Zero rows are hidden when there are several series. */
export function ChartTip(props: {
  active?: boolean;
  payload?: TipEntry[];
  label?: string | number;
  title: (label: string) => string;
  value: (v: number) => string;
  total?: string;
}) {
  if (!props.active || !props.payload?.length) return null;
  const rows = props.payload.length > 1 ? props.payload.filter((p) => Number(p.value) !== 0) : props.payload;
  return (
    <div className="rounded-xl border border-border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-lg">
      <p className="mb-1 font-semibold first-letter:uppercase">{props.title(String(props.label ?? ""))}</p>
      {rows.map((p) => (
        <p key={String(p.dataKey)} className="flex items-center gap-2">
          <span aria-hidden className="h-2.5 w-2.5 rounded-[3px]" style={{ background: p.fill ?? p.color }} />
          <span className="text-muted-foreground">{p.name}</span>
          <span className="ml-auto pl-3 font-semibold tabular-nums">{props.value(Number(p.value))}</span>
        </p>
      ))}
      {props.total && rows.length !== 1 ? (
        <p className="mt-1 flex justify-between border-t border-border pt-1 font-semibold">
          <span>{props.total}</span>
          <span className="tabular-nums">{props.value(props.payload.reduce((s, p) => s + Number(p.value), 0))}</span>
        </p>
      ) : null}
    </div>
  );
}

export const axisTick = { fontSize: 11, fill: "hsl(var(--muted-foreground))" };
export const gridStroke = "hsl(var(--border))";

/** Ranked horizontal bars with the value written next to each one. */
export function RankBars(props: {
  items: Array<{ key: string; label: string; value: number; text?: string; note?: string; muted?: boolean; color?: string }>;
  color?: string;
  /** Base for the percentage; omit to hide it. */
  whole?: number;
}) {
  const f = useInsightsFormat();
  const max = Math.max(1, ...props.items.map((i) => i.value));
  return (
    <ul className="space-y-2.5">
      {props.items.map((i) => (
        <li key={i.key}>
          <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
            <span className={cn("min-w-0 truncate", i.muted && "text-muted-foreground")}>{i.label}</span>
            <span className="shrink-0 font-semibold tabular-nums">
              {i.text ?? f.n(i.value)}
              {props.whole ? <span className="ml-1.5 text-xs font-normal text-muted-foreground">{f.pct(share(i.value, props.whole))}</span> : null}
            </span>
          </div>
          <div className="h-2 rounded-full bg-muted/60">
            <div
              className={cn("h-full rounded-full transition-[width] duration-700 motion-reduce:transition-none", i.muted && "bg-muted-foreground/40")}
              style={{ width: `${i.value > 0 ? Math.max(1.5, (i.value / max) * 100) : 0}%`, background: i.muted ? undefined : i.color ?? props.color ?? chartColor(1) }}
            />
          </div>
          {i.note ? <p className="mt-1 text-xs text-muted-foreground">{i.note}</p> : null}
        </li>
      ))}
    </ul>
  );
}

/** One bar split in parts, each part named and counted below it. */
export function SplitBar({ parts }: { parts: Array<{ key: string; label: string; value: number; color: string; text?: string }> }) {
  const f = useInsightsFormat();
  const total = parts.reduce((s, p) => s + p.value, 0);
  return (
    <div>
      <div className="flex h-5 gap-0.5 overflow-hidden rounded-md" aria-hidden>
        {parts.filter((p) => p.value > 0).map((p) => (
          <div key={p.key} title={`${p.label}: ${p.text ?? f.n(p.value)}`} className="min-w-[3px] transition-[flex-grow] duration-700 motion-reduce:transition-none" style={{ flexGrow: p.value, flexBasis: 0, background: p.color }} />
        ))}
      </div>
      <dl className="mt-3 grid gap-3" style={{ gridTemplateColumns: `repeat(${parts.length}, minmax(0, 1fr))` }}>
        {parts.map((p) => (
          <div key={p.key} className="min-w-0">
            <dt className="flex items-start gap-1.5 text-xs text-muted-foreground">
              <span className="mt-0.5 h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: p.color }} />
              <span className="min-w-0 break-words">{p.label}</span>
            </dt>
            <dd className="mt-0.5 text-lg font-extrabold tabular-nums leading-tight">
              {p.text ?? f.n(p.value)}
              <span className="ml-1.5 text-xs font-normal text-muted-foreground">{f.pct(share(p.value, total))}</span>
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** Steps of a funnel; each one shows what part of the previous step it kept. */
export function Funnel({ steps }: { steps: Array<{ key: string; label: string; value: number }> }) {
  const { t } = useTranslation();
  const f = useInsightsFormat();
  const max = Math.max(1, ...steps.map((s) => s.value));
  return (
    <ol className="space-y-1">
      {steps.map((s, i) => (
        <li key={s.key} data-testid={`funnel-${s.key}`}>
          {i > 0 && steps[i - 1].value > 0 ? (
            <p className="py-1 text-center text-xs text-muted-foreground">
              ↓ {t("staffPortal.eventConsole.insights.funnelKept", { pct: f.pct(share(s.value, steps[i - 1].value)) })}
            </p>
          ) : null}
          <div className="relative h-12">
            <div
              className="absolute inset-y-0 left-1/2 -translate-x-1/2 rounded-lg transition-[width] duration-700 motion-reduce:transition-none"
              style={{ width: `${Math.max(2, (s.value / max) * 100)}%`, background: chartColor(2, 0.28) }}
            />
            <div className="absolute inset-0 flex items-center justify-center gap-2 px-2 text-sm">
              <span className="text-lg font-extrabold tabular-nums">{f.n(s.value)}</span>
              <span className="truncate">{s.label}</span>
            </div>
          </div>
        </li>
      ))}
    </ol>
  );
}

export function SectionTitle({ icon, title, note }: { icon: ReactNode; title: string; note?: string }) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 pt-2">
      <span className="text-primary" aria-hidden>{icon}</span>
      <h2 className="text-lg font-extrabold">{title}</h2>
      {note ? <span className="text-xs text-muted-foreground">{note}</span> : null}
    </div>
  );
}
