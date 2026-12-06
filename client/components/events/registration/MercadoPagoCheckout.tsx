import { useEffect, useState } from "react";
import { initMercadoPago, Payment } from "@mercadopago/sdk-react";
import { Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { mercadoPagoLocale, normalizeLocale } from "@shared/i18n";
import { logger } from "@/utils/logger";

interface MercadoPagoCheckoutProps {
  publicKey: string;
  preferenceId: string;
  amountCents: number;
  amountLabel: string;
  initPoint?: string | null;
  loading?: boolean;
  onSubmitCard: (payload: {
    token: string;
    paymentMethodId: string;
    installments: number;
  }) => Promise<void>;
  onCashOrWalletPending?: () => void;
  onError: (message: string) => void;
}

/**
 * Mercado Pago Payment Brick inside Triboo checkout chrome.
 * Card payments submit a token to our backend (marketplace application_fee).
 * Wallet / OXXO may redirect via preference; pending OXXO confirms via webhook.
 */
export default function MercadoPagoCheckout({
  publicKey,
  preferenceId,
  amountCents,
  amountLabel,
  initPoint,
  loading,
  onSubmitCard,
  onCashOrWalletPending,
  onError,
}: MercadoPagoCheckoutProps) {
  const { t, i18n } = useTranslation();
  const [ready, setReady] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [cashPending, setCashPending] = useState(false);

  useEffect(() => {
    try {
      const mpLocale = mercadoPagoLocale(normalizeLocale(i18n.language));
      initMercadoPago(publicKey, { locale: mpLocale });
      setReady(true);
    } catch (err) {
      logger.error("mp_init_failed", err);
      onError(t("registrationWizard.payment.mpInitFailed"));
    }
  }, [publicKey, onError, t, i18n.language]);

  if (!ready) {
    return (
      <div className="rounded-xl border border-border bg-card/60 p-6 flex justify-center">
        <Loader2 className="w-6 h-6 animate-spin text-primary" />
      </div>
    );
  }

  const amount = Math.max(0, amountCents) / 100;

  if (cashPending) {
    return (
      <div className="rounded-xl border border-primary/25 bg-primary/5 p-5 space-y-3 text-center">
        <p className="text-sm font-medium text-foreground">
          {t("registrationWizard.payment.mpPendingOxxo")}
        </p>
        <p className="text-xs text-muted-foreground">
          {t("registrationWizard.payment.mpPendingOxxoHint")}
        </p>
        {initPoint ? (
          <a
            href={initPoint}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex text-sm font-semibold text-primary underline-offset-2 hover:underline"
          >
            {t("registrationWizard.payment.mpOpenVoucher")}
          </a>
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground text-center">{amountLabel}</p>
      {(loading || submitting) && (
        <div className="flex justify-center py-2">
          <Loader2 className="w-5 h-5 animate-spin text-primary" />
        </div>
      )}
      <div className="rounded-xl border border-border bg-card overflow-hidden p-2">
        <Payment
          initialization={{
            amount,
            preferenceId,
            marketplace: true,
          }}
          customization={{
            paymentMethods: {
              maxInstallments: 1,
              creditCard: "all",
              debitCard: "all",
              ticket: "all",
              mercadoPago: "all",
            },
          }}
          onSubmit={async ({ formData }) => {
            setSubmitting(true);
            try {
              const data = formData as {
                token?: string;
                payment_method_id?: string;
                payment_type_id?: string;
                installments?: number;
              };
              const token = String(data.token || "");
              const paymentMethodId = String(data.payment_method_id || "");
              const paymentTypeId = String(data.payment_type_id || "").toLowerCase();
              const method = paymentMethodId.toLowerCase();
              const installments = Number(data.installments || 1);
              const isCashOrWallet =
                paymentTypeId === "ticket" ||
                paymentTypeId === "atm" ||
                paymentTypeId === "bank_transfer" ||
                method.includes("oxxo") ||
                method.includes("paycash") ||
                method === "account_money" ||
                method === "consumer_credits";

              if (!token) {
                // Only treat as OXXO/wallet when the brick indicates a non-card method.
                // Missing token on a card attempt is a failure, not a pending cash voucher.
                if (isCashOrWallet) {
                  setCashPending(true);
                  onCashOrWalletPending?.();
                  return;
                }
                onError(t("registrationWizard.payment.failed"));
                return;
              }
              if (!paymentMethodId) {
                onError(t("registrationWizard.payment.failed"));
                return;
              }
              await onSubmitCard({ token, paymentMethodId, installments });
            } catch (err) {
              onError(
                err instanceof Error
                  ? err.message
                  : t("registrationWizard.payment.failed"),
              );
            } finally {
              setSubmitting(false);
            }
          }}
          onError={(error) => {
            logger.error("mp_brick_error", error);
            onError(t("registrationWizard.payment.failed"));
          }}
          onReady={() => undefined}
        />
      </div>
      <p className="text-[11px] text-muted-foreground text-center">
        {t("registrationWizard.payment.mpPowered")
          ? t("registrationWizard.payment.mpPowered")
          : t("registrationWizard.payment.secure")}
      </p>
    </div>
  );
}
