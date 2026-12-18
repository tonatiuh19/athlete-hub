import { useTranslation } from "react-i18next";
import { Info } from "lucide-react";
import type { RegistrationMoney, RegistrationMoneyTotals } from "@shared/registrationMoney";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { formatMoneyCents } from "@/utils/eventFormat";
import { getNumberLocale } from "@/utils/dateLocale";

/** Signed MXN amount: "$550.00", "−$29.08". */
export function useSignedMoney() {
  const { i18n } = useTranslation();
  const locale = getNumberLocale(i18n.language);
  return (cents: number) => `${cents < 0 ? "−" : ""}$${formatMoneyCents(Math.abs(cents), locale)}`;
}

/** What the athlete was charged for this registration (its share of a group charge). */
export function RegistrationPaidCell({ money, fallbackCents }: { money?: RegistrationMoney; fallbackCents: number }) {
  const { t } = useTranslation();
  const fmt = useSignedMoney();
  if (!money) return <span className="tabular-nums">{fmt(fallbackCents)}</span>;
  if (money.state === "free") return <span className="text-muted-foreground">{t("staffPortal.registrations.money.free")}</span>;
  if (money.state === "unpaid") return <span className="text-muted-foreground">{t("staffPortal.registrations.money.unpaid")}</span>;
  return (
    <span className="flex flex-col whitespace-nowrap">
      <span className={cn("tabular-nums font-medium", money.state === "refunded" && "text-muted-foreground line-through")}>
        {fmt(money.paid_cents)}
      </span>
      {money.state !== "paid" ? (
        <span className="text-[10px] font-medium text-destructive">
          {t(`staffPortal.registrations.money.state.${money.state}`)}
        </span>
      ) : null}
    </span>
  );
}

function Breakdown({ money }: { money: RegistrationMoney | RegistrationMoneyTotals }) {
  const { t } = useTranslation();
  const fmt = useSignedMoney();
  const rows: Array<[string, number, string?]> = [
    [t("staffPortal.registrations.money.paid"), money.paid_cents],
    ...(money.refunded_cents ? [[t("staffPortal.registrations.money.refunded"), -money.refunded_cents] as [string, number]] : []),
    [t("staffPortal.registrations.money.tribooFee"), -money.triboo_fee_cents],
    [t("staffPortal.registrations.money.processorFee"), -money.processor_fee_cents],
  ];
  return (
    <div className="min-w-[220px] space-y-1 text-xs">
      {rows.map(([label, cents]) => (
        <div key={label} className="flex justify-between gap-4">
          <span className="text-muted-foreground">{label}</span>
          <span className="tabular-nums">{fmt(cents)}</span>
        </div>
      ))}
      <div className="flex justify-between gap-4 border-t border-border pt-1 font-semibold">
        <span>{t("staffPortal.registrations.money.net")}</span>
        <span className={cn("tabular-nums", money.net_cents < 0 ? "text-destructive" : "text-success")}>{fmt(money.net_cents)}</span>
      </div>
      <p className="pt-1 text-[10px] text-muted-foreground">{t("staffPortal.registrations.money.breakdownHint")}</p>
    </div>
  );
}

/** What the organizer keeps, with the fee breakdown on hover/focus. */
export function RegistrationNetCell({ money }: { money?: RegistrationMoney }) {
  const fmt = useSignedMoney();
  if (!money || money.state === "free" || money.state === "unpaid") return <span className="text-muted-foreground">—</span>;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={(e) => e.stopPropagation()}
          className={cn(
            "inline-flex items-center gap-1 whitespace-nowrap rounded-md font-semibold tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring",
            money.net_cents < 0 ? "text-destructive" : "text-success",
          )}
        >
          {fmt(money.net_cents)}
          <Info className="h-3 w-3 opacity-60" aria-hidden />
        </button>
      </TooltipTrigger>
      <TooltipContent side="left" className="p-3">
        <Breakdown money={money} />
      </TooltipContent>
    </Tooltip>
  );
}

/** Totals for every registration matching the current filter (all pages). */
export function RegistrationMoneyTotalsBar({ totals }: { totals: RegistrationMoneyTotals | null | undefined }) {
  const { t } = useTranslation();
  const fmt = useSignedMoney();
  if (!totals || totals.count === 0) return null;
  const fees = totals.triboo_fee_cents + totals.processor_fee_cents;
  const items: Array<{ key: string; label: string; value: string; tone?: string }> = [
    { key: "paid", label: t("staffPortal.registrations.money.paid"), value: fmt(totals.paid_cents) },
    ...(totals.refunded_cents
      ? [{ key: "refunded", label: t("staffPortal.registrations.money.refunded"), value: fmt(-totals.refunded_cents) }]
      : []),
    { key: "fees", label: t("staffPortal.registrations.money.fees"), value: fmt(-fees) },
  ];
  return (
    <div
      className="mt-3 flex flex-col gap-3 rounded-xl border border-border bg-muted/30 p-3 sm:flex-row sm:items-center sm:justify-between"
      data-testid="registration-money-totals"
    >
      <div className="text-xs text-muted-foreground">
        {t("staffPortal.registrations.money.totalsLabel", { count: totals.count })}
      </div>
      <div className="grid grid-cols-2 gap-x-6 gap-y-2 sm:flex sm:items-center">
        {items.map((it) => (
          <div key={it.key} className="text-right sm:text-left">
            <div className="text-[11px] text-muted-foreground">{it.label}</div>
            <div className="font-semibold tabular-nums">{it.value}</div>
          </div>
        ))}
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              className="col-span-2 rounded-lg bg-success/10 px-3 py-1.5 text-right outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-left"
            >
              <div className="text-[11px] text-success">{t("staffPortal.registrations.money.net")}</div>
              <div className={cn("text-lg font-bold tabular-nums", totals.net_cents < 0 ? "text-destructive" : "text-success")}>
                {fmt(totals.net_cents)}
              </div>
            </button>
          </TooltipTrigger>
          <TooltipContent side="top" className="p-3">
            <Breakdown money={totals} />
          </TooltipContent>
        </Tooltip>
      </div>
    </div>
  );
}
