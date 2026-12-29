import { useEffect, useMemo, useState } from "react";
import { Loader2, Receipt } from "lucide-react";
import { useTranslation } from "react-i18next";
import MercadoPagoCheckout from "@/components/events/registration/MercadoPagoCheckout";
import StripeCheckout from "@/components/events/registration/StripePaymentForm";
import { Button } from "@/components/ui/button";
import WizardBackButton from "@/components/events/registration/WizardBackButton";
import { useToast } from "@/hooks/use-toast";
import { useAppDispatch, useAppSelector, useAppStore } from "@/store/hooks";
import {
  confirmGroupRegistration,
  applyGroupCheckoutPaymentMethod,
  reportGroupAsyncPaymentIssued,
  setGroupCheckoutError,
  setGroupWizardStep,
  selectGroupAppliedDiscountCode,
  setGroupPaymentBusy,
  startGroupCheckoutPayment,
} from "@/store/slices/groupRegistrationCheckoutSlice";
import { reportStageClosed } from "@/store/stageClosed";
import { fetchPaymentConfig } from "@/store/slices/registrationCheckoutSlice";
import CheckoutPaymentMethodSelector from "@/components/events/registration/CheckoutPaymentMethodSelector";
import AsyncPaymentPendingCard from "@/components/events/registration/AsyncPaymentPendingCard";
import type { AsyncPaymentPendingInfo } from "@/components/events/registration/StripePaymentForm";
import { computeCheckoutBreakdown } from "@shared/checkoutBreakdown";
import { methodAllowedForAmount, type PaymentMethodKey } from "@shared/feePlans";
import { buildClientFeeContext } from "@/utils/clientFeeContext";
import CheckoutPriceBreakdown from "@/components/events/registration/CheckoutPriceBreakdown";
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
  const store = useAppStore();
  const {
    checkout,
    loadingConfirm,
    pending3dsClientSecret,
    simulationToken,
  } = useAppSelector((s) => s.groupRegistration);
  const appliedDiscountCode = useAppSelector(selectGroupAppliedDiscountCode);
  const { paymentConfig, loadingConfig } = useAppSelector(
    (s) => s.registrationCheckout,
  );
  const [mpPaying, setMpPaying] = useState(false);
  const eventDetail = useAppSelector((s) => s.marketplace.eventDetail);
  const loadingMethod = useAppSelector((s) => s.groupRegistration.loadingCheckout);
  const [asyncPending, setAsyncPending] = useState<AsyncPaymentPendingInfo | null>(null);

  const [stripeBusy, setStripeBusy] = useState(false);
  // While the bank or Stripe is working, or a voucher is out, the price must not move.
  const paymentBusy =
    stripeBusy || mpPaying || loadingConfirm || Boolean(asyncPending) || Boolean(pending3dsClientSecret);
  useEffect(() => {
    dispatch(setGroupPaymentBusy(paymentBusy));
  }, [dispatch, paymentBusy]);
  useEffect(() => () => void dispatch(setGroupPaymentBusy(false)), [dispatch]);

  // Resumed checkout whose voucher was already issued: show it, there is nothing left to fill in.
  // A different checkout never inherits the previous one's voucher.
  const issuedVoucher = checkout?.issuedVoucher;
  useEffect(() => {
    setAsyncPending(issuedVoucher ? { kind: "oxxo", ...issuedVoucher } : null);
  }, [checkout?.paymentPublicUuid, issuedVoucher]);
  const selectedMethod: PaymentMethodKey = checkout?.paymentMethod ?? "card";
  const enabledMethods: PaymentMethodKey[] = checkout?.enabledPaymentMethods?.length
    ? checkout.enabledPaymentMethods
    : ["card"];
  const showMethodPicker =
    Boolean(eventDetail?.feePlan) &&
    checkout?.provider !== "mercadopago" &&
    (checkout?.amountCents ?? 0) > 0 &&
    enabledMethods.length > 1;

  /** Per-method totals: Triboo fee is locked (discounts), only processing changes. */
  const methodTotals = useMemo(() => {
    const out: Partial<Record<PaymentMethodKey, number>> = {};
    if (!showMethodPicker || !checkout || !eventDetail?.feePlan) return out;
    const fb = checkout.feeBreakdown;
    for (const m of enabledMethods) {
      const ctx = buildClientFeeContext(eventDetail, {
        method: m,
        participants: (checkout.lineItems ?? []).length || 1,
      });
      out[m] = computeCheckoutBreakdown({
        // Discounted list: organizer share (pass-through) or the sticker total (absorb-all).
        listPriceCents:
          checkout.feePresentation === "absorb_all"
            ? Number(checkout.amountCents)
            : Number(checkout.registrationAmountCents ?? 0),
        serviceFeePercent: 0,
        feePresentation: checkout.feePresentation ?? "pass_through",
        feeContext: ctx,
        tribooTotalOverrideCents: fb ? fb.tribooFeeCents + fb.tribooFeeIvaCents : undefined,
      }).athleteTotalCents;
    }
    out[selectedMethod] = checkout.amountCents;
    return out;
  }, [showMethodPicker, checkout, eventDetail, enabledMethods, selectedMethod]);

  useEffect(() => {
    if (checkout?.provider !== "mercadopago") {
      // Simulations pay with the test key; without the token this overwrote it with the live config.
      void dispatch(fetchPaymentConfig({ simulationToken }));
    }
  }, [checkout?.provider, dispatch, simulationToken]);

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
      registrationCheckoutIsReady(checkout, checkout.amountCents, appliedDiscountCode),
  );

  const showStripe = Boolean(
    checkout &&
      checkout.amountCents > 0 &&
      checkout.provider !== "mercadopago" &&
      checkout.clientSecret &&
      paymentConfig?.publishableKey &&
      registrationCheckoutIsReady(checkout, checkout.amountCents, appliedDiscountCode),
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

  const handleBeforeCharge = async (): Promise<boolean> => {
    if (!checkout) return false;
    const result = await dispatch(
      startGroupCheckoutPayment({ slug, paymentPublicUuid: checkout.paymentPublicUuid }),
    );
    if (startGroupCheckoutPayment.fulfilled.match(result)) return true;
    if (!store.getState().groupRegistration.stageClosed) {
      const message = result.payload ?? t("registrationWizard.stageChange.checkFailed");
      dispatch(setGroupCheckoutError(message));
      toast({ variant: "destructive", title: message });
    }
    return false;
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
      if (reportStageClosed(dispatch, "group", err)) return;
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
      <WizardBackButton
        onClick={() => dispatch(setGroupWizardStep("review"))}
        disabled={loadingConfirm}
        className="h-9"
      />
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
            <CheckoutPriceBreakdown
              className="mt-3"
              feePresentation={checkout.feePresentation ?? "pass_through"}
              listPriceCents={
                checkout.listPriceCents ??
                checkout.registrationAmountCents ??
                Math.max(0, (checkout.amountCents ?? 0) - (checkout.serviceFeeCents ?? 0))
              }
              ticketCount={checkout.itemCount ?? checkout.lineItems?.length ?? 0}
              discountAmountCents={checkout.discountAmountCents ?? 0}
              discountCode={checkout.discountCode ?? null}
              feeParts={checkout.feeBreakdown ?? null}
              serviceFeeCents={checkout.serviceFeeCents ?? 0}
              totalCents={checkout.amountCents ?? 0}
            />
          </div>
        </div>
      </div>

      {showMethodPicker && !asyncPending && checkout ? (
        <CheckoutPaymentMethodSelector
          methods={enabledMethods.filter(
            (m) => m === selectedMethod || methodAllowedForAmount(m, methodTotals[m] ?? 0),
          )}
          selected={selectedMethod}
          totalsCents={methodTotals}
          loading={loadingMethod}
          disabled={loadingConfirm}
          onSelect={(m) =>
            void dispatch(
              applyGroupCheckoutPaymentMethod({
                slug,
                paymentPublicUuid: checkout.paymentPublicUuid,
                paymentMethod: m,
              }),
            )
          }
        />
      ) : null}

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
      ) : asyncPending ? (
        <AsyncPaymentPendingCard info={asyncPending} paymentPublicUuid={checkout?.paymentPublicUuid} />
      ) : showStripe ? (
        <StripeCheckout
          method={selectedMethod}
          key={`${checkout.clientSecret}-${selectedMethod}`}
          amountLabel={amountLabel}
          loading={loadingConfirm || loadingMethod}
          clientSecret={checkout.clientSecret!}
          onBeforeCharge={handleBeforeCharge}
          onBusyChange={setStripeBusy}
          onStripeSuccess={handleStripeSuccess}
          onStripeError={handleStripeError}
          onPayWithSavedCard={selectedMethod === "card" ? handlePayWithSavedCard : undefined}
          onAsyncPending={(info) => {
            setAsyncPending(info);
            void dispatch(
              reportGroupAsyncPaymentIssued({ slug, paymentPublicUuid: checkout.paymentPublicUuid }),
            );
          }}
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
    </div>
  );
}
