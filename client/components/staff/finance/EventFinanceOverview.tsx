import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { AlertTriangle, ArrowRight, Clock, Wallet } from "lucide-react";
import type { EventFinanceSummary } from "@shared/eventFinance";
import { formatMoneyCents } from "@/utils/eventFormat";
import { getNumberLocale } from "@/utils/dateLocale";
import { buildAttentionItems } from "@/utils/eventOverview";
import AttentionDetail from "@/components/staff/event-console/AttentionDetail";

interface Props {
  finance: EventFinanceSummary;
  /** "compact": event overview tile (collected + net + link). "full": payments section breakdown. */
  variant: "compact" | "full";
  /** Where "Ver detalle" goes (payments section); omitted when the viewer can't open it. */
  detailHref?: string | null;
}

/** Money overview from real payments; reconciles with the organizer's Stripe dashboard. */
export default function EventFinanceOverview({ finance, variant, detailHref }: Props) {
  const { t, i18n } = useTranslation();
  const locale = getNumberLocale(i18n.language);
  const money = (cents: number) => `$${formatMoneyCents(cents, locale)}`;

  const unpaidItems = buildAttentionItems({
    unpaidRegistrations: finance.unpaid_registrations,
    unpaidConfirmed: finance.unpaid_confirmed_count,
    oxxoPending: finance.oxxo_pending,
    paidUnregistered: finance.paid_unregistered,
    pendingCount: 0,
    waitlistCount: 0,
    cancelledCount: 0,
  });
  const unpaid =
    unpaidItems.length > 0 ? (
      <div className="space-y-2">
        {unpaidItems.map((item) => (
          <div
            key={item.kind}
            role={item.tone === "danger" ? "alert" : undefined}
            data-testid={item.tone === "danger" ? "finance-unpaid-alert" : "finance-oxxo-pending"}
            className={
              item.tone === "danger"
                ? "flex items-start gap-2 rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
                : "flex items-start gap-2 rounded-xl border border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground"
            }
          >
            {item.tone === "danger" ? <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> : <Clock className="mt-0.5 h-4 w-4 shrink-0" />}
            <span className="min-w-0">
              <span className="block font-semibold">
                {t(`staffPortal.eventOverview.attention.${item.kind}`, {
                  count: item.count,
                  amount: money(item.amountCents ?? 0),
                })}
              </span>
              {variant === "full" ? <AttentionDetail item={item} /> : null}
            </span>
          </div>
        ))}
      </div>
    ) : null;

  if (variant === "compact") {
    return (
      <div className="card-sport space-y-3 p-4" data-testid="finance-overview-compact">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Wallet className="h-4 w-4 text-primary" />
            {t("staffPortal.eventFinance.title")}
          </div>
          {detailHref ? (
            <Link
              to={detailHref}
              className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
            >
              {t("staffPortal.eventFinance.viewDetail")}
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          ) : null}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <div className="text-2xl font-bold text-primary" data-testid="finance-collected">
              {money(finance.collected_cents)}
            </div>
            <div className="text-xs text-muted-foreground">
              {t("staffPortal.eventFinance.collected", { count: finance.collected_count })}
            </div>
          </div>
          <div>
            <div className="text-2xl font-bold text-accent" data-testid="finance-net">
              {money(finance.net_cents)}
            </div>
            <div className="text-xs text-muted-foreground">{t("staffPortal.eventFinance.net")}</div>
          </div>
        </div>
        {unpaid}
      </div>
    );
  }

  const rows: Array<{ key: string; label: string; cents: number; sign?: "-" | "="; strong?: boolean }> = [
    { key: "gross", label: t("staffPortal.eventFinance.gross"), cents: finance.gross_cents },
    { key: "refunded", label: t("staffPortal.eventFinance.refunded", { count: finance.refunded_count }), cents: finance.refunded_cents, sign: "-" },
    { key: "collected", label: t("staffPortal.eventFinance.collected", { count: finance.collected_count }), cents: finance.collected_cents, strong: true },
    { key: "triboo", label: t("staffPortal.eventFinance.tribooFee"), cents: finance.triboo_fee_cents, sign: "-" },
    { key: "processor", label: t("staffPortal.eventFinance.processorFee"), cents: finance.processor_fee_cents, sign: "-" },
    { key: "net", label: t("staffPortal.eventFinance.net"), cents: finance.net_cents, sign: "=", strong: true },
  ];

  return (
    <div className="space-y-3 rounded-2xl border border-border bg-card/50 p-4" data-testid="finance-overview-full">
      <div className="flex items-center gap-2 text-sm font-semibold">
        <Wallet className="h-4 w-4 text-primary" />
        {t("staffPortal.eventFinance.title")}
      </div>
      <dl className="divide-y divide-border/60 text-sm">
        {rows.map((r) => (
          <div
            key={r.key}
            data-testid={`finance-row-${r.key}`}
            className={`flex items-center justify-between gap-3 py-2 ${r.strong ? "font-semibold" : ""}`}
          >
            <dt className={r.strong ? "" : "text-muted-foreground"}>{r.label}</dt>
            <dd className={`tabular-nums ${r.key === "net" ? "text-accent" : ""}`}>
              {r.sign === "-" && r.cents > 0 ? "−" : ""}
              {money(r.cents)}
            </dd>
          </div>
        ))}
      </dl>
      {finance.by_method.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {finance.by_method.map((m) => (
            <span
              key={m.method}
              className="rounded-full border border-border bg-muted/40 px-2.5 py-1 text-xs"
            >
              {t(`staffPortal.eventFinance.methods.${m.method}`, { defaultValue: m.method })} ·{" "}
              {t("staffPortal.eventOverview.money.paidCount", { count: m.count, formatted: m.count.toLocaleString(locale) })} ·{" "}
              {money(m.amount_cents)}
            </span>
          ))}
        </div>
      ) : null}
      <p className="text-xs text-muted-foreground">{t("staffPortal.eventFinance.stripeNote")}</p>
      {unpaid}
    </div>
  );
}
