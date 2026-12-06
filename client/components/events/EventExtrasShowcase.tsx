import { useTranslation } from "react-i18next";
import { Sparkles } from "lucide-react";
import type { EventExtra, FeePresentation } from "@shared/api";
import { formatPriceMxn } from "@/utils/eventFormat";
import { cn } from "@/lib/utils";

export type EventExtraShowcaseItem = Pick<
  EventExtra,
  "id" | "name" | "price_cents" | "extra_type"
> &
  Partial<Pick<EventExtra, "description" | "image_url" | "capacity" | "sold_count" | "sales_status">>;

export interface EventExtrasShowcaseProps {
  extras: EventExtraShowcaseItem[];
  serviceFeePercent?: number;
  feePresentation?: FeePresentation;
  /** Single column (phone / sidebar previews) instead of a 2-col grid. */
  compact?: boolean;
  className?: string;
}

/**
 * Read-only list of an event's add-ons (shirts, medals, experiences) with prices.
 * Athletes pick quantities later in the registration wizard; the public page and the
 * staff preview both use this so organizers see exactly what athletes will see.
 */
export default function EventExtrasShowcase({
  extras,
  serviceFeePercent = 0,
  feePresentation = "pass_through",
  compact = false,
  className,
}: EventExtrasShowcaseProps) {
  const { t, i18n } = useTranslation();
  const visible = extras.filter((e) => e.sales_status !== "ended");
  if (visible.length === 0) return null;
  const showFeeNote = feePresentation === "pass_through" && serviceFeePercent > 0;

  return (
    <section className={cn("space-y-3", className)}>
      <div>
        <h2 className="flex items-center gap-2 text-lg font-bold text-foreground">
          <Sparkles className="h-4 w-4 text-primary" />
          {t("eventDetail.extrasTitle")}
        </h2>
        <p className="text-sm text-muted-foreground">{t("eventDetail.extrasHint")}</p>
      </div>
      <ul className={cn("grid gap-3", compact ? "grid-cols-1" : "sm:grid-cols-2")}>
        {visible.map((extra) => {
          const soldOut =
            extra.capacity != null && Number(extra.sold_count ?? 0) >= Number(extra.capacity);
          return (
            <li
              key={extra.id}
              className={cn(
                "flex gap-3 rounded-xl border border-border bg-card/60 p-3",
                soldOut && "opacity-60",
              )}
            >
              {extra.image_url ? (
                <img
                  src={extra.image_url}
                  alt=""
                  loading="lazy"
                  className="h-14 w-14 shrink-0 rounded-lg border border-border object-cover"
                />
              ) : null}
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex flex-wrap items-center gap-x-2">
                  <p className="text-sm font-semibold text-foreground break-words">{extra.name}</p>
                  <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
                    {t(`staffPortal.eventEdit.extraTypes.${extra.extra_type}`)}
                  </span>
                </div>
                {extra.description ? (
                  <p className="text-xs leading-relaxed text-muted-foreground line-clamp-2">
                    {extra.description}
                  </p>
                ) : null}
                <p className="text-sm font-medium text-primary">
                  {extra.price_cents === 0
                    ? t("registrationWizard.extras.free")
                    : formatPriceMxn(extra.price_cents, i18n.language)}
                  {extra.price_cents > 0 && showFeeNote ? (
                    <span className="ml-1 text-xs font-normal text-muted-foreground">
                      + {t("registrationWizard.extras.feeNote")}
                    </span>
                  ) : null}
                </p>
                {soldOut ? (
                  <p className="text-xs text-destructive">{t("registrationWizard.extras.soldOut")}</p>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
