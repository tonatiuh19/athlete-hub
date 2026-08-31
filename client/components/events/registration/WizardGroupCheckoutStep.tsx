import { useEffect, useMemo, useState } from "react";
import { Loader2, Receipt } from "lucide-react";
import { useTranslation } from "react-i18next";
import MercadoPagoCheckout from "@/components/events/registration/MercadoPagoCheckout";
import StripeCheckout from "@/components/events/registration/StripePaymentForm";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  confirmGroupRegistration,
  setGroupCheckoutError,
  setGroupWizardStep,
} from "@/store/slices/groupRegistrationCheckoutSlice";
import { fetchPaymentConfig } from "@/store/slices/registrationCheckoutSlice";
import api, { athleteAuthHeaders } from "@/lib/api";
import { formatPriceMxn } from "@/utils/eventFormat";
import { registrationCheckoutIsReady } from "@/utils/registrationCheckoutPayment";

interface WizardGroupCheckoutStepProps {
  slug: string;
  eventTitle: string;
}

export default function WizardGroupCheckoutStep({
  slug,
  eventTitle,
}: WizardGroupCheckoutStepProps) {
  const { t, i18n } = useTranslation();
  const { toast } = useToast();
  const dispatch = useAppDispatch();
  const {
    checkout,
    loadingConfirm,
    pending3dsClientSecret,
    discountCode,
  } = useAppSelector((s) => s.groupRegistration);
  const { paymentConfig, loadingConfig } = useAppSelector(
    (s) => s.registrationCheckout,
  );
  const [mpPaying, setMpPaying] = useState(false);

  useEffect(() => {
    if (checkout?.provider !== "mercadopago") {
      void dispatch(fetchPaymentConfig());
    }
  }, [checkout?.provider, dispatch]);

  const amountLabel = useMemo(
    () => formatPriceMxn(checkout?.amountCents ?? 0, i18n.language),
    [checkout?.amountCents, i18n.language],
  );

  const showMp = Boolean(
    checkout &&
      checkout.amountCents > 0 &&
      checkout.provider === "mercadopago" &&
      checkout.mpPreferenceId &&
      checkout.mpPublicKey &&
      registrationCheckoutIsReady(checkout, checkout.amountCents, discountCode),
  );

  const showStripe = Boolean(
    checkout &&
      checkout.amountCents > 0 &&
      checkout.provider !== "mercadopago" &&
      checkout.clientSecret &&
      paymentConfig?.publishableKey &&
      registrationCheckoutIsReady(checkout, checkout.amountCents, discountCode),
  );

  const handleStripeSuccess = async (paymentIntentId: string) => {
    if (!checkout) return;
    await dispatch(
      confirmGroupRegistration({
        slug,
        paymentPublicUuid: checkout.paymentPublicUuid,
        paymentIntentId,
      }),
    );
  };

  const handlePayWithSavedCard = async (paymentMethodId: string) => {
    if (!checkout) return;
    await dispatch(
      confirmGroupRegistration({
        slug,
        paymentPublicUuid: checkout.paymentPublicUuid,
        paymentMethodId,
      }),
    );
  };

  const handleStripeError = (message: string) => {
    dispatch(setGroupCheckoutError(message));
  };

  const handleMpCardPay = async (payload: {
    token: string;
    paymentMethodId: string;
    installments: number;
  }) => {
    if (!checkout) return;
    setMpPaying(true);
    try {
      const { data } = await api.post<{
        success?: boolean;
        pending?: boolean;
        error?: string;
      }>(
        `/events/${slug}/register/mp/pay`,
        {
          paymentPublicUuid: checkout.paymentPublicUuid,
          token: payload.token,
          paymentMethodId: payload.paymentMethodId,
          installments: payload.installments,
        },
        { headers: athleteAuthHeaders },
      );
      if (data.pending) {
        dispatch(setGroupCheckoutError(t("registrationWizard.payment.mpPendingOxxo")));
        toast({ title: t("registrationWizard.payment.mpPendingOxxo") });
        return;
      }
      if (data.success) {
        await dispatch(
          confirmGroupRegistration({
            slug,
            paymentPublicUuid: checkout.paymentPublicUuid,
          }),
        );
      } else {
        dispatch(
          setGroupCheckoutError(
            data.error || t("registrationWizard.payment.failed"),
          ),
        );
      }
    } catch (err: unknown) {
      const message =
        (err as { response?: { data?: { error?: string } } })?.response?.data
          ?.error || t("registrationWizard.payment.failed");
      dispatch(setGroupCheckoutError(message));
    } finally {
      setMpPaying(false);
    }
  };

  const handleFreeConfirm = async () => {
    if (!checkout) return;
    await dispatch(
      confirmGroupRegistration({
        slug,
        paymentPublicUuid: checkout.paymentPublicUuid,
      }),
    );
  };

  if (!checkout) {
    return (
      <div className="py-8 text-center text-muted-foreground text-sm">
        {t("common.loading")}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-border bg-card/40 p-4">
        <div className="flex items-start gap-3">
          <Receipt className="w-5 h-5 text-primary shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <p className="text-xs text-muted-foreground truncate">{eventTitle}</p>
            <p className="text-sm font-bold text-foreground">
              {t("groupRegistration.orderSummary", {
                count: checkout.itemCount ?? checkout.lineItems?.length ?? 0,
              })}
            </p>
            <div className="mt-3 space-y-1 text-xs text-muted-foreground">
              {(checkout.registrationAmountCents != null ||
                checkout.serviceFeeCents != null) &&
              (checkout.serviceFeeCents ?? 0) > 0 ? (
                <>
                  <div className="flex justify-between">
                    <span>{t("eventDetail.inscription")}</span>
                    <span>
                      {formatPriceMxn(
                        checkout.registrationAmountCents ??
                          Math.max(
                            0,
                            (checkout.amountCents ?? 0) -
                              (checkout.serviceFeeCents ?? 0),
                          ),
                        i18n.language,
                      )}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>{t("eventDetail.serviceFee")}</span>
                    <span>
                      {formatPriceMxn(checkout.serviceFeeCents ?? 0, i18n.language)}
                    </span>
                  </div>
                </>
              ) : null}
              <div className="flex justify-between font-bold text-primary pt-1 border-t border-border">
                <span>{t("eventDetail.total")}</span>
                <span>{amountLabel}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {loadingConfig && !paymentConfig && !showMp ? (
        <div className="flex justify-center py-6">
          <Loader2 className="w-6 h-6 animate-spin text-primary" />
        </div>
      ) : showMp && checkout.mpPreferenceId && checkout.mpPublicKey ? (
        <MercadoPagoCheckout
          publicKey={checkout.mpPublicKey}
          preferenceId={checkout.mpPreferenceId}
          initPoint={checkout.mpInitPoint}
          amountCents={checkout.amountCents}
          amountLabel={amountLabel}
          loading={loadingConfirm || mpPaying}
          onSubmitCard={handleMpCardPay}
          onCashOrWalletPending={() =>
            dispatch(setGroupCheckoutError(t("registrationWizard.payment.mpPendingOxxo")))
          }
          onError={(message) => dispatch(setGroupCheckoutError(message))}
        />
      ) : showStripe ? (
        <StripeCheckout
          amountLabel={amountLabel}
          loading={loadingConfirm}
          clientSecret={checkout.clientSecret!}
          onStripeSuccess={handleStripeSuccess}
          onStripeError={handleStripeError}
          onPayWithSavedCard={handlePayWithSavedCard}
          actionClientSecret={pending3dsClientSecret}
          publishableKey={paymentConfig?.publishableKey}
        />
      ) : checkout.amountCents <= 0 ? (
        <Button
          className="w-full btn-primary"
          disabled={loadingConfirm}
          onClick={() => void handleFreeConfirm()}
        >
          {loadingConfirm ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            t("groupRegistration.confirmFree")
          )}
        </Button>
      ) : (
        <p className="text-sm text-destructive text-center">
          {t("registrationWizard.payment.unavailable")}
        </p>
      )}

      <Button
        type="button"
        variant="ghost"
        className="w-full"
        onClick={() => dispatch(setGroupWizardStep("review"))}
      >
        {t("common.back")}
      </Button>
    </div>
  );
}
