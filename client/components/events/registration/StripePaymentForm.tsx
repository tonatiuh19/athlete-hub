import { useEffect, useState } from "react";
import {
  loadStripe,
  type PaymentIntent,
  type Stripe,
  type StripeElements,
  type StripeError,
} from "@stripe/stripe-js";
import { Elements, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js";
import { useTheme } from "@/components/ThemeProvider";
import { AlertCircle, Loader2, Lock, Plus } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import PaymentMethodCard from "@/components/payments/PaymentMethodCard";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { fetchPaymentMethods } from "@/store/slices/paymentMethodsSlice";
import { stripePaymentElementOptions } from "@/lib/stripePaymentElementOptions";
import { buildStripeAppearance } from "@/lib/stripeAppearance";
import { normalizeLocale, stripeElementsLocale } from "@shared/i18n";

/**
 * Problems the athlete fixes in place (incomplete fields, declines, wrong CVC, failed 3DS):
 * stay on the form with an inline message. Anything else is a real failure screen.
 */
function isRecoverableInline(error: StripeError): boolean {
  return (
    error.type === "validation_error" ||
    error.type === "card_error" ||
    // Failed / abandoned 3DS is not a card_error, but the fix is the same: retry or change card.
    error.code === "payment_intent_authentication_failure"
  );
}

/**
 * confirmPayment always opens Stripe's voucher pop-up (with the account holder's name). Confirming
 * the OXXO method directly with handleActions: false issues the same voucher and lets us draw it.
 * `elements.submit()` must have run already.
 */
async function confirmOxxoWithoutPopup(
  stripe: Stripe,
  elements: StripeElements,
  clientSecret: string,
): Promise<{ error?: StripeError; paymentIntent?: PaymentIntent }> {
  const created = await stripe.createPaymentMethod({ elements });
  if (created.error) return { error: created.error };
  return stripe.confirmOxxoPayment(
    clientSecret,
    { payment_method: created.paymentMethod.id },
    { handleActions: false },
  );
}

interface StripePaymentFormProps {
  amountLabel: string;
  loading: boolean;
  onStripeSuccess: (paymentIntentId: string) => void;
  onStripeError: (message: string) => void;
  onPayWithSavedCard?: (paymentMethodId: string) => void | Promise<void>;
  /** When saved-card confirm requires 3DS */
  actionClientSecret?: string | null;
  publishableKey?: string;
  /** OXXO voucher / SPEI instructions issued — payment completes asynchronously. */
  onAsyncPending?: (info: AsyncPaymentPendingInfo) => void;
  /**
   * Confirm on the server (MSI plan selected): Stripe only accepts a fixed installment plan at
   * confirm time, so the card is tokenized here and confirmed via `onPayWithSavedCard`.
   */
  serverConfirm?: boolean;
  /** Method the PaymentIntent is locked to. "oxxo" shows Triboo's own voucher, not Stripe's. */
  method?: "card" | "oxxo" | "spei";
  /**
   * Runs after the form validates and right before Stripe charges / issues the voucher. Resolve
   * false to stop: the caller already explains why (e.g. the price stage closed).
   */
  onBeforeCharge?: () => Promise<boolean>;
  /** True from the Pay click until Stripe answers (including the bank's verification). */
  onBusyChange?: (busy: boolean) => void;
}

export interface AsyncPaymentPendingInfo {
  kind: "oxxo" | "spei";
  /** Stripe-hosted voucher (OXXO) or transfer instructions (SPEI). */
  hostedUrl: string | null;
  /** Unix seconds (OXXO voucher expiry). */
  expiresAt: number | null;
}

function PaymentFormInner({
  amountLabel,
  loading,
  onStripeSuccess,
  onStripeError,
  onPayWithSavedCard,
  actionClientSecret,
  publishableKey,
  onAsyncPending,
  serverConfirm = false,
  method,
  onBeforeCharge,
  onBusyChange,
  clientSecret,
}: StripePaymentFormProps & { clientSecret: string }) {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const stripe = useStripe();
  const elements = useElements();
  const [processing, setProcessing] = useState(false);
  const [elementReady, setElementReady] = useState(false);
  const [elementComplete, setElementComplete] = useState(false);
  const [inlineError, setInlineError] = useState<string | null>(null);
  /** After a decline Stripe marks the field invalid itself — don't also say "complete your card". */
  const [cardRejected, setCardRejected] = useState(false);
  const [useNewCard, setUseNewCard] = useState(false);
  const [actionStripe, setActionStripe] = useState<Stripe | null>(null);
  const [inlineActionSecret, setInlineActionSecret] = useState<string | null>(null);
  const { paymentMethods, defaultPaymentMethodId } =
    useAppSelector((s) => s.paymentMethods);
  const [selectedPmId, setSelectedPmId] = useState<string | null>(null);

  useEffect(() => {
    dispatch(fetchPaymentMethods());
  }, [dispatch]);

  useEffect(() => {
    if (defaultPaymentMethodId) {
      setSelectedPmId(defaultPaymentMethodId);
    } else if (paymentMethods.length > 0) {
      setSelectedPmId(paymentMethods[0].id);
    }
  }, [defaultPaymentMethodId, paymentMethods]);

  const activeActionSecret = actionClientSecret ?? inlineActionSecret;

  useEffect(() => {
    if (!activeActionSecret || !publishableKey) {
      setActionStripe(null);
      return;
    }
    let cancelled = false;
    void loadStripe(publishableKey).then((s) => {
      if (!cancelled) setActionStripe(s);
    });
    return () => {
      cancelled = true;
    };
  }, [activeActionSecret, publishableKey]);

  const hasSavedCards = Boolean(onPayWithSavedCard) && (paymentMethods.length > 0);
  const showNewCardForm = !hasSavedCards || useNewCard;
  const needsAction = Boolean(activeActionSecret && actionStripe);

  const working = processing || Boolean(activeActionSecret);
  useEffect(() => {
    onBusyChange?.(working);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [working]);

  // Switching saved ↔ new card remounts the Payment Element: start from an empty state.
  useEffect(() => {
    setElementReady(false);
    setElementComplete(false);
    setInlineError(null);
  }, [showNewCardForm]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!showNewCardForm && selectedPmId && onPayWithSavedCard) {
      setProcessing(true);
      try {
        await onPayWithSavedCard(selectedPmId);
      } finally {
        setProcessing(false);
      }
      return;
    }

    if (!stripe || !elements) return;
    // Belt and braces: the button is disabled until the Payment Element is complete.
    if (!elementComplete) {
      setInlineError(t("registrationWizard.payment.completeCardDetails"));
      return;
    }

    setInlineError(null);
    if (serverConfirm && onPayWithSavedCard) {
      setProcessing(true);
      try {
        const submitted = await elements.submit();
        if (submitted.error) {
          setInlineError(submitted.error.message || t("registrationWizard.payment.failed"));
          return;
        }
        const { error: pmError, paymentMethod } = await stripe.createPaymentMethod({ elements });
        if (pmError || !paymentMethod) {
          setInlineError(pmError?.message || t("registrationWizard.payment.failed"));
          return;
        }
        await onPayWithSavedCard(paymentMethod.id);
      } finally {
        setProcessing(false);
      }
      return;
    }
    setProcessing(true);
    // submit() first and synchronously: Apple Pay / Google Pay only open from the click itself.
    const submitted = await elements.submit();
    if (submitted.error) {
      setProcessing(false);
      setInlineError(submitted.error.message || t("registrationWizard.payment.failed"));
      return;
    }
    if (onBeforeCharge && !(await onBeforeCharge())) {
      setProcessing(false);
      return;
    }
    const { error, paymentIntent } =
      method === "oxxo"
        ? await confirmOxxoWithoutPopup(stripe, elements, clientSecret)
        : await stripe.confirmPayment({
            elements,
            redirect: "if_required",
            confirmParams: {
              return_url: window.location.href,
            },
          });
    setProcessing(false);

    if (error) {
      if (isRecoverableInline(error)) {
        setCardRejected(error.type !== "validation_error");
        setInlineError(error.message || t("registrationWizard.payment.failed"));
        return;
      }
      onStripeError(error.message || t("registrationWizard.payment.failed"));
      return;
    }
    // stripe-js types omit async-method next_action payloads; read them via a narrow shape.
    const nextAction = paymentIntent?.next_action as
      | {
          type: string;
          oxxo_display_details?: { hosted_voucher_url?: string; expires_after?: number };
          display_bank_transfer_instructions?: { hosted_instructions_url?: string };
        }
      | null
      | undefined;
    if (paymentIntent?.status === "succeeded") {
      onStripeSuccess(paymentIntent.id);
    } else if (
      paymentIntent?.status === "requires_action" &&
      (nextAction?.type === "oxxo_display_details" ||
        nextAction?.type === "display_bank_transfer_instructions")
    ) {
      // Async methods: Stripe.js already showed the voucher / CLABE; finalize via webhook.
      onAsyncPending?.(
        nextAction.type === "oxxo_display_details"
          ? {
              kind: "oxxo",
              hostedUrl: nextAction.oxxo_display_details?.hosted_voucher_url ?? null,
              expiresAt: nextAction.oxxo_display_details?.expires_after ?? null,
            }
          : {
              kind: "spei",
              hostedUrl:
                nextAction.display_bank_transfer_instructions?.hosted_instructions_url ?? null,
              expiresAt: null,
            },
      );
    } else if (
      paymentIntent?.status === "requires_action" &&
      paymentIntent.client_secret
    ) {
      setInlineActionSecret(paymentIntent.client_secret);
    } else {
      onStripeError(t("registrationWizard.payment.pending"));
    }
  };

  const handleCompleteAuthentication = async () => {
    if (!actionStripe || !activeActionSecret) return;
    setProcessing(true);
    const { error, paymentIntent } = await actionStripe.confirmCardPayment(
      activeActionSecret,
      { return_url: window.location.href },
    );
    setProcessing(false);
    if (error) {
      if (isRecoverableInline(error)) {
        // Failed / cancelled 3DS: back to the card form to retry or use another card.
        setInlineActionSecret(null);
        setInlineError(error.message || t("registrationWizard.payment.failed"));
        return;
      }
      onStripeError(error.message || t("registrationWizard.payment.failed"));
      return;
    }
    if (paymentIntent?.status === "succeeded") {
      setInlineActionSecret(null);
      onStripeSuccess(paymentIntent.id);
    } else {
      onStripeError(t("registrationWizard.payment.pending"));
    }
  };

  const busy = loading || processing;

  if (needsAction) {
    return (
      <div className="space-y-4">
        <p className="text-sm text-primary rounded-xl border border-primary/30 bg-primary/5 px-3 py-2">
          {t("registrationWizard.payment.authenticationRequired")}
        </p>
        <Button
          type="button"
          disabled={busy}
          onClick={() => void handleCompleteAuthentication()}
          className="w-full h-11 bg-gradient-to-r from-cyan to-blue-electric text-navy-deep font-bold"
        >
          {busy ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <>
              <Lock className="w-4 h-4 mr-2" />
              {t("registrationWizard.payment.completeAuthentication")}
            </>
          )}
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {hasSavedCards && !useNewCard ? (
        <div className="space-y-2">
          {paymentMethods.map((method) => (
            <PaymentMethodCard
              key={method.id}
              method={method}
              selectable
              selected={selectedPmId === method.id}
              onSelect={() => setSelectedPmId(method.id)}
            />
          ))}
          <button
            type="button"
            onClick={() => setUseNewCard(true)}
            className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl border border-dashed border-border text-xs text-muted-foreground hover:text-primary hover:border-cyan/40 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            {t("registrationWizard.payment.useNewCard")}
          </button>
        </div>
      ) : null}

      {showNewCardForm ? (
        <>
          {hasSavedCards ? (
            <button
              type="button"
              onClick={() => setUseNewCard(false)}
              className="text-xs text-primary hover:underline"
            >
              {t("registrationWizard.payment.useSavedCard")}
            </button>
          ) : null}
          <div className="rounded-xl border border-border bg-card/60 p-4">
            <PaymentElement
              options={stripePaymentElementOptions}
              onReady={() => setElementReady(true)}
              onChange={(event) => {
                setElementComplete(event.complete);
                setInlineError(null);
                if (event.complete) setCardRejected(false);
              }}
            />
          </div>
        </>
      ) : null}

      {inlineError ? (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          {inlineError}
        </p>
      ) : null}

      <Button
        type="submit"
        disabled={
          busy ||
          (showNewCardForm && (!stripe || !elements || !elementReady || !elementComplete)) ||
          (!showNewCardForm && !selectedPmId)
        }
        className="w-full h-11 bg-gradient-to-r from-cyan to-blue-electric text-navy-deep font-bold"
      >
        {busy ? (
          <Loader2 className="w-4 h-4 animate-spin" />
        ) : (
          <>
            <Lock className="w-4 h-4 mr-2" />
            {t("registrationWizard.payment.pay", { amount: amountLabel })}
          </>
        )}
      </Button>
      {showNewCardForm && elementReady && !elementComplete && !busy && !cardRejected ? (
        <p className="text-xs text-center text-muted-foreground">
          {t("registrationWizard.payment.completeCardDetails")}
        </p>
      ) : null}
      <p className="text-[10px] text-center text-muted-foreground flex items-center justify-center gap-1">
        <Lock className="w-3 h-3" />
        {t("registrationWizard.payment.secure")}
      </p>
    </form>
  );
}

interface StripeCheckoutProps extends StripePaymentFormProps {
  clientSecret: string;
  publishableKey: string;
}

export default function StripeCheckout(props: StripeCheckoutProps) {
  const { clientSecret, publishableKey, ...rest } = props;
  const [stripePromise] = useState(() => loadStripe(publishableKey));
  const { resolvedTheme } = useTheme();
  const { i18n } = useTranslation();
  const isDark = (resolvedTheme ?? "dark") !== "light";
  const locale = stripeElementsLocale(normalizeLocale(i18n.language));

  if (!stripePromise || !clientSecret) return null;

  return (
    <Elements
      stripe={stripePromise}
      options={{
        clientSecret,
        locale,
        appearance: buildStripeAppearance(isDark),
        // MSI: the card is tokenized client-side and confirmed on the server with the plan.
        // OXXO: tokenized too, so the voucher is ours to show.
        ...(rest.serverConfirm || rest.method === "oxxo" ? { paymentMethodCreation: "manual" as const } : {}),
      }}
    >
      <PaymentFormInner {...rest} clientSecret={clientSecret} publishableKey={publishableKey} />
    </Elements>
  );
}
