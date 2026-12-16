import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import { formatPriceMxn } from "@/utils/eventFormat";
import { showsServiceFeeNote } from "@shared/eventPriceDisplay";
import type { FeePresentation } from "@shared/checkoutBreakdown";

/** Ticket price label shared by the card and the tier ladder: free tickets read "Gratis". */
export function useTicketPriceFormatter(): (cents: number) => string {
  const { t, i18n } = useTranslation();
  return (cents: number) =>
    Number(cents) > 0 ? formatPriceMxn(cents, i18n.language) : t("eventPrice.free");
}

/**
 * "+ service fee" hint shown next to pass_through ticket prices. Never carries an amount:
 * fees depend on the payment method and are itemized in checkout.
 */
export function ServiceFeeNote({ className }: { className?: string }) {
  const { t } = useTranslation();
  return (
    <span
      data-testid="service-fee-note"
      className={cn("text-[10px] leading-tight text-muted-foreground", className)}
    >
      {t("eventPrice.serviceFeeNote")}
    </span>
  );
}

interface CategoryPriceBlockProps {
  /** Category list (ticket) price in cents. */
  listPriceCents: number;
  feePresentation?: FeePresentation | string | null;
  /** Future tier in a gap between stages: price not revealed yet. */
  priceHidden?: boolean;
  className?: string;
}

/**
 * Price row of an athlete-facing category card (event page, staff "Vista previa", simulation).
 * pass_through → ticket price + "+ service fee"; absorb_all → final price, IVA included.
 */
export default function CategoryPriceBlock({
  listPriceCents,
  feePresentation,
  priceHidden = false,
  className,
}: CategoryPriceBlockProps) {
  const { t } = useTranslation();
  const formatTicketPrice = useTicketPriceFormatter();
  const absorbAll = feePresentation === "absorb_all";
  const feeNote = showsServiceFeeNote(feePresentation, listPriceCents);
  return (
    <div
      data-testid="category-price-block"
      className={cn(
        "flex justify-between items-center gap-3 text-sm border-t border-border pt-3",
        className,
      )}
    >
      <span className="text-muted-foreground">
        {absorbAll ? t("eventDetail.finalPrice") : t("eventPrice.ticketPrice")}
      </span>
      <div className="text-right">
        <span data-testid="category-price" className="font-bold text-primary text-base">
          {priceHidden
            ? t("eventDetail.tiers.soon")
            : formatTicketPrice(listPriceCents)}
        </span>
        {priceHidden ? null : absorbAll ? (
          <p className="text-[10px] text-muted-foreground mt-0.5">
            {t("eventDetail.finalPriceIvaIncluded")}
          </p>
        ) : feeNote ? (
          <p className="mt-0.5">
            <ServiceFeeNote />
          </p>
        ) : null}
      </div>
    </div>
  );
}
