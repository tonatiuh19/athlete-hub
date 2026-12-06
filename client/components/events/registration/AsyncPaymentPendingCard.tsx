import { Clock } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import type { AsyncPaymentPendingInfo } from "@/components/events/registration/StripePaymentForm";
import { ASYNC_HOLD_DAYS_CLIENT } from "@/utils/clientFeeContext";

/** OXXO voucher / SPEI CLABE issued: instructions link + "spot reserved until" notice. */
export default function AsyncPaymentPendingCard({ info }: { info: AsyncPaymentPendingInfo }) {
  const { t, i18n } = useTranslation();
  const until = new Date(
    info.expiresAt ? info.expiresAt * 1000 : Date.now() + ASYNC_HOLD_DAYS_CLIENT * 86_400_000,
  );
  const untilLabel = new Intl.DateTimeFormat(i18n.language, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(until);
  return (
    <div className="rounded-xl border border-success/40 bg-success/10 p-4 space-y-2 animate-slide-up">
      <p className="text-sm font-semibold text-foreground">
        {t(`registrationWizard.paymentMethod.pendingTitle.${info.kind}`)}
      </p>
      <p className="text-xs text-muted-foreground leading-relaxed">
        {t(`registrationWizard.paymentMethod.pendingBody.${info.kind}`)}
      </p>
      <p className="flex items-center gap-1.5 text-xs font-medium text-foreground">
        <Clock className="h-3.5 w-3.5 text-success" />
        {t("registrationWizard.paymentMethod.spotHeldUntil", { date: untilLabel })}
      </p>
      {info.hostedUrl ? (
        <Button asChild size="sm" className="w-full sm:w-auto">
          <a href={info.hostedUrl} target="_blank" rel="noopener noreferrer">
            {t(`registrationWizard.paymentMethod.openInstructions.${info.kind}`)}
          </a>
        </Button>
      ) : null}
    </div>
  );
}
