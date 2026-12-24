import { useMemo, type ComponentType } from "react";
import { useTranslation } from "react-i18next";
import { Cake, Clock, MapPin, ReceiptText, ShoppingCart, TrendingDown, TrendingUp, Users } from "lucide-react";
import { buildHighlights, type Highlight } from "@/lib/eventInsights";
import type { EventInsights } from "@shared/eventInsights";
import { useInsightsFormat } from "./chartKit";

const K = "staffPortal.eventConsole.insights.highlights";

/** The main findings, written out, so nobody has to read every chart. */
export default function HighlightsStrip({ data }: { data: EventInsights }) {
  const { t } = useTranslation();
  const f = useInsightsFormat();
  const items = useMemo(() => buildHighlights(data), [data]);
  if (items.length === 0) return null;

  const view = (h: Highlight): [ComponentType<{ className?: string }>, string] => {
    switch (h.kind) {
      case "pace": {
        const up = h.after > h.before;
        return [up ? TrendingUp : TrendingDown, t(`${K}.pace`, { label: h.label, date: f.day(h.date), before: f.n(h.before), after: f.n(h.after) })];
      }
      case "peak": return [Clock, t(`${K}.peak`, { pct: f.pct(h.share), from: f.hour(h.from), to: f.hour(h.to) })];
      case "visitors": return [MapPin, t(`${K}.visitors`, { pct: f.pct(h.share) })];
      case "topState": return [MapPin, t(`${K}.topState`, { pct: f.pct(h.share), name: h.name })];
      case "age": return [Cake, t(`${K}.age`, { band: h.band, count: h.count })];
      case "together": return [Users, t(`${K}.together`, { count: h.count, pct: f.pct(h.share) })];
      case "vouchers": return [ReceiptText, t(`${K}.vouchers`, { count: h.count })];
      case "unfinished": return [ShoppingCart, t(`${K}.unfinished`, { count: h.count })];
    }
  };

  return (
    <ul className="grid gap-px overflow-hidden rounded-2xl border border-border bg-border sm:grid-cols-2 xl:grid-cols-3" data-testid="insights-highlights">
      {items.map((h) => {
        const [Icon, text] = view(h);
        return (
          <li key={h.kind} data-kind={h.kind} className="flex items-start gap-3 bg-card p-4 text-sm leading-snug">
            <span className="mt-px text-primary" aria-hidden><Icon className="h-4 w-4" /></span>
            <span>{text}</span>
          </li>
        );
      })}
    </ul>
  );
}
