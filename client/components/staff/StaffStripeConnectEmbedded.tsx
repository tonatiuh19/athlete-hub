import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { loadConnectAndInitialize, type StripeConnectInstance } from "@stripe/connect-js";
import {
  ConnectAccountManagement,
  ConnectAccountOnboarding,
  ConnectComponentsProvider,
  ConnectNotificationBanner,
  ConnectPayouts,
} from "@stripe/react-connect-js";
import { Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { useAppDispatch } from "@/store/hooks";
import {
  createOrganizerAccountSession,
  syncOrganizerPayouts,
} from "@/store/slices/staffPortalSlice";
import { getStripeConnectLocale } from "@/utils/dateLocale";
import { logger } from "@/utils/logger";

type Props = {
  publishableKey?: string | null;
  payoutReady: boolean;
  onFallbackToHostedLink?: () => void;
};

/**
 * In-app Stripe Connect embedded onboarding for marketplace recipients.
 * Connect.js calls fetchClientSecret for the initial session and refreshes.
 * When publishable key is missing from status, we seed one AccountSession and
 * reuse that client secret for the first Connect.js call (no double create).
 */
export default function StaffStripeConnectEmbedded({
  publishableKey: publishableKeyProp,
  payoutReady,
  onFallbackToHostedLink,
}: Props) {
  const { t, i18n } = useTranslation();
  const { toast } = useToast();
  const dispatch = useAppDispatch();
  const [connectInstance, setConnectInstance] = useState<StripeConnectInstance | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const seededSecretRef = useRef<string | null>(null);
  const connectLocale = useMemo(
    () => getStripeConnectLocale(i18n.language),
    [i18n.language],
  );

  const fetchClientSecret = useCallback(async () => {
    if (seededSecretRef.current) {
      const seeded = seededSecretRef.current;
      seededSecretRef.current = null;
      return seeded;
    }
    const result = await dispatch(createOrganizerAccountSession());
    if (createOrganizerAccountSession.fulfilled.match(result)) {
      return result.payload.clientSecret;
    }
    const message =
      (createOrganizerAccountSession.rejected.match(result) && result.payload) ||
      t("staffPortal.errors.startPayoutVerification");
    throw new Error(message);
  }, [dispatch, t]);

  useEffect(() => {
    let cancelled = false;
    async function init() {
      setLoading(true);
      setError(null);
      seededSecretRef.current = null;
      try {
        let pk = publishableKeyProp?.trim() || "";
        if (!pk) {
          const sessionResult = await dispatch(createOrganizerAccountSession());
          if (!createOrganizerAccountSession.fulfilled.match(sessionResult)) {
            throw new Error(
              (createOrganizerAccountSession.rejected.match(sessionResult) &&
                sessionResult.payload) ||
                t("staffPortal.errors.startPayoutVerification"),
            );
          }
          pk = sessionResult.payload.publishableKey?.trim() || "";
          seededSecretRef.current = sessionResult.payload.clientSecret;
        }
        if (!pk) {
          throw new Error(t("staffPortal.errors.stripePublishableKeyMissing"));
        }

        const instance = loadConnectAndInitialize({
          publishableKey: pk,
          fetchClientSecret,
          locale: connectLocale,
          appearance: {
            overlays: "dialog",
            variables: {
              colorPrimary: "#1e3a5f",
              colorBackground: "#ffffff",
              colorText: "#0f172a",
              colorDanger: "#dc2626",
              borderRadius: "12px",
              fontFamily: "inherit",
            },
          },
        });
        if (!cancelled) {
          setConnectInstance(instance);
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        logger.error("staff.connectEmbedded.initFailed", { message });
        if (!cancelled) {
          setError(message);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void init();
    return () => {
      cancelled = true;
    };
  }, [dispatch, fetchClientSecret, publishableKeyProp, t]);

  useEffect(() => {
    if (!connectInstance) return;
    connectInstance.update({ locale: connectLocale });
  }, [connectInstance, connectLocale]);

  const handleExit = useCallback(() => {
    void dispatch(syncOrganizerPayouts());
    toast({ title: t("staffPortal.payouts.embedded.syncedAfterExit") });
  }, [dispatch, t, toast]);

  if (loading) {
    return (
      <div className="card-sport p-8 flex flex-col items-center justify-center gap-3 text-muted-foreground">
        <Loader2 className="w-6 h-6 animate-spin text-primary" />
        <p className="text-sm">{t("staffPortal.payouts.embedded.loading")}</p>
      </div>
    );
  }

  if (error || !connectInstance) {
    return (
      <div className="card-sport p-5 space-y-3 border-destructive/30">
        <p className="text-sm text-destructive">
          {error || t("staffPortal.payouts.embedded.loadError")}
        </p>
        {onFallbackToHostedLink ? (
          <Button type="button" variant="outline" onClick={onFallbackToHostedLink}>
            {t("staffPortal.payouts.embedded.openHostedFallback")}
          </Button>
        ) : null}
      </div>
    );
  }

  return (
    <ConnectComponentsProvider connectInstance={connectInstance}>
      <div className="space-y-4">
        <div className="rounded-xl border border-border overflow-hidden bg-card">
          <ConnectNotificationBanner
            onNotificationsChange={() => {
              void dispatch(syncOrganizerPayouts());
            }}
          />
        </div>

        {!payoutReady ? (
          <div className="card-sport p-4 sm:p-5 space-y-3">
            <div>
              <h3 className="font-semibold">
                {t("staffPortal.payouts.embedded.onboardingTitle")}
              </h3>
              <p className="text-xs text-muted-foreground mt-1">
                {t("staffPortal.payouts.embedded.onboardingHint")}
              </p>
            </div>
            <ConnectAccountOnboarding onExit={handleExit} />
          </div>
        ) : (
          <div className="space-y-4">
            <div className="card-sport p-4 sm:p-5 space-y-3">
              <h3 className="font-semibold">
                {t("staffPortal.payouts.embedded.payoutsTitle")}
              </h3>
              <ConnectPayouts />
            </div>
            <div className="card-sport p-4 sm:p-5 space-y-3">
              <h3 className="font-semibold">
                {t("staffPortal.payouts.embedded.accountTitle")}
              </h3>
              <ConnectAccountManagement />
            </div>
          </div>
        )}
      </div>
    </ConnectComponentsProvider>
  );
}
