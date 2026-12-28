import { useEffect, useRef } from "react";
import { Clock } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { useAppSelector } from "@/store/hooks";
import OxxoVoucherCard from "@/components/payments/OxxoVoucherCard";
import type { AsyncPaymentPendingInfo } from "@/components/events/registration/StripePaymentForm";
import { ASYNC_HOLD_DAYS_CLIENT } from "@/utils/clientFeeContext";

/** OXXO voucher / SPEI CLABE issued: instructions link + "spot reserved until" notice. */
export default function AsyncPaymentPendingCard({
  info,
  paymentPublicUuid,
}: {
  info: AsyncPaymentPendingInfo;
  paymentPublicUuid?: string;
}) {
  const { t, i18n } = useTranslation();
  const until = new Date(
    info.expiresAt
      ? info.expiresAt * 1000
      : Date.now() + ASYNC_HOLD_DAYS_CLIENT * 86_400_000,
  );
  const untilLabel = new Intl.DateTimeFormat(i18n.language, {
    dateStyle: "medium",
    timeStyle: "short",
    // Same clock as the voucher below: OXXO expires on Mexico City time.
    ...(info.kind === "oxxo" ? { timeZone: "America/Mexico_City" } : {}),
  }).format(until);
  // Same voucher the card below loads: once paid, expired or replaced, "your voucher is ready" is wrong.
  const voucherStatus = useAppSelector((s) =>
    s.oxxoVoucher.id === paymentPublicUuid
      ? s.oxxoVoucher.data?.status
      : undefined,
  );
  const settled =
    info.kind === "oxxo" && voucherStatus != null && voucherStatus !== "open";
  // The pay button was at the bottom of the form: bring what replaced it into view, again when the
  // voucher arrives (its height moves the page and would cancel a smooth scroll).
  const topRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    topRef.current?.scrollIntoView?.({ block: "start" });
  }, [voucherStatus]);
  const ownVoucher =
    info.kind === "oxxo" && paymentPublicUuid
      ? `/voucher/${paymentPublicUuid}`
      : null;
  const openUrl = ownVoucher ?? info.hostedUrl;
  return (
    <div ref={topRef} className="scroll-mt-4 space-y-4">
      {settled ? null : (
        <div className="rounded-xl border border-success/40 bg-success/10 p-4 space-y-2 animate-slide-up">
          <p className="text-sm font-semibold text-foreground">
            {t(`registrationWizard.paymentMethod.pendingTitle.${info.kind}`)}
          </p>
          <p className="text-xs text-muted-foreground leading-relaxed">
            {t(`registrationWizard.paymentMethod.pendingBody.${info.kind}`)}
          </p>
          <p className="flex items-center gap-1.5 text-xs font-medium text-foreground">
            <Clock className="h-3.5 w-3.5 text-success" />
            {t("registrationWizard.paymentMethod.spotHeldUntil", {
              date: untilLabel,
            })}
          </p>
          {openUrl ? (
            <Button asChild size="sm" className="w-full sm:w-auto">
              <a href={openUrl} target="_blank" rel="noopener noreferrer">
                {t(
                  `registrationWizard.paymentMethod.openInstructions.${info.kind}`,
                )}
              </a>
            </Button>
          ) : null}
        </div>
      )}
      {ownVoucher && paymentPublicUuid ? (
        <OxxoVoucherCard
          paymentPublicUuid={paymentPublicUuid}
          fallbackUrl={info.hostedUrl}
        />
      ) : null}
    </div>
  );
}
