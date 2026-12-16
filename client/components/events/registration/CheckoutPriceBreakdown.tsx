import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import { formatPriceMxn } from "@/utils/eventFormat";
import {
  buildCheckoutDisplayLines,
  type CheckoutDisplayInput,
  type CheckoutDisplayLine,
} from "@shared/checkoutDisplayLines";

export interface CheckoutBreakdownExtraRow {
  key: string | number;
  name: string;
  quantity: number;
  totalCents: number;
}

interface CheckoutPriceBreakdownProps extends Omit<CheckoutDisplayInput, "extrasCents"> {
  extras?: CheckoutBreakdownExtraRow[];
  discountCode?: string | null;
  /** Group orders: "Boletos (n)" instead of "Precio del boleto". */
  ticketCount?: number;
  /** Hide the "Total a pagar" row (caller renders its own). */
  hideTotal?: boolean;
  className?: string;
}

/**
 * Itemized athlete checkout: ticket → extras → Triboo fee → processing (per method) →
 * discount → "Total a pagar". Rows always sum to the amount charged (see
 * buildCheckoutDisplayLines). Legacy events show a single service-fee row.
 */
export default function CheckoutPriceBreakdown({
  extras = [],
  discountCode,
  ticketCount,
  hideTotal = false,
  className,
  ...input
}: CheckoutPriceBreakdownProps) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const extrasCents = extras.reduce((s, e) => s + e.totalCents, 0);
  const { lines, totalCents } = buildCheckoutDisplayLines({ ...input, extrasCents });
  const hasV2Fees = lines.some((l) => l.kind === "triboo_fee");

  const label = (line: CheckoutDisplayLine): string => {
    switch (line.kind) {
      case "ticket":
        return ticketCount && ticketCount > 1
          ? t("checkoutBreakdown.ticketsPrice", { count: ticketCount })
          : input.feePresentation === "absorb_all"
            ? t("registrationWizard.checkout.finalPrice")
            : t("checkoutBreakdown.ticketPrice");
      case "triboo_fee":
        return t("checkoutBreakdown.tribooFee");
      case "processing_fee":
        return line.method
          ? t("checkoutBreakdown.processingFee", {
              method: t(`checkoutBreakdown.methods.${line.method}`),
            })
          : t("checkoutBreakdown.processingFeeGeneric");
      case "service_fee":
        return t("checkoutBreakdown.serviceFee");
      case "discount":
        return discountCode
          ? `${t("checkoutBreakdown.discount")} (${discountCode})`
          : t("checkoutBreakdown.discount");
    }
  };

  const row = (line: CheckoutDisplayLine) => (
    <div
      key={line.kind}
      data-testid={`checkout-line-${line.kind}`}
      data-cents={line.cents}
      className={cn("flex justify-between gap-3", line.kind === "discount" && "text-success")}
    >
      <span className="min-w-0">{label(line)}</span>
      <span className="shrink-0 tabular-nums">
        {line.cents < 0 ? "−" : ""}
        {formatPriceMxn(Math.abs(line.cents), lang)}
      </span>
    </div>
  );

  const [ticket, ...rest] = lines;
  return (
    <div data-testid="checkout-breakdown" className={cn("space-y-1 text-xs text-muted-foreground", className)}>
      {row(ticket)}
      {extras.map((e) => (
        <div key={e.key} data-testid="checkout-line-extra" data-cents={e.totalCents} className="flex justify-between gap-3">
          <span className="min-w-0 truncate">
            {e.name}
            {e.quantity > 1 ? ` ×${e.quantity}` : ""}
          </span>
          <span className="shrink-0 tabular-nums">{formatPriceMxn(e.totalCents, lang)}</span>
        </div>
      ))}
      {rest.map(row)}
      {hasV2Fees ? (
        <p className="text-[10px] text-muted-foreground/80">{t("checkoutBreakdown.feesIncludeIva")}</p>
      ) : null}
      {hideTotal ? null : (
        <div
          data-testid="checkout-line-total"
          data-cents={totalCents}
          className="flex items-baseline justify-between gap-3 border-t border-border pt-1.5 font-bold text-primary"
        >
          <span>{t("checkoutBreakdown.total")}</span>
          <span className="text-sm tabular-nums">{formatPriceMxn(totalCents, lang)}</span>
        </div>
      )}
    </div>
  );
}
