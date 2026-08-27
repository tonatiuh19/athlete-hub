import { useEffect } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  Banknote,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  AlertTriangle,
} from "lucide-react";
import MetaHelmet from "@/components/MetaHelmet";
import PortalErrorAlert from "@/components/athlete/PortalErrorAlert";
import { useEventConsoleRequired } from "@/components/staff/event-console/EventConsoleContext";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  fetchEventHubSummary,
  fetchOrganizerPayoutStatus,
} from "@/store/slices/staffPortalSlice";
import { useEnsureStaffEventDetail } from "@/hooks/useEnsureStaffEventDetail";
import { eventConsolePaymentsPath } from "@/utils/eventConsoleNav";
import { getNumberLocale } from "@/utils/dateLocale";
import type { StaffRole } from "@shared/api";

export default function EventConsoleCobros() {
  const { t, i18n } = useTranslation();
  const { eventId } = useEventConsoleRequired();
  const dispatch = useAppDispatch();
  const { role } = useAppSelector((s) => s.staffAuth);
  const {
    payoutStatus,
    loadingPayoutStatus,
    payoutStatusError,
    eventHubSummary,
    loadingEventHubSummary,
  } = useAppSelector((s) => s.staffPortal);
  const { event } = useEnsureStaffEventDetail(eventId);
  const staffRole: StaffRole = role === "admin" ? "admin" : "organizer";
  const numLocale = getNumberLocale(i18n.language);
  const isOrganizer = role === "organizer";

  useEffect(() => {
    if (!role) return;
    void dispatch(fetchEventHubSummary({ eventId, role: staffRole }));
    if (isOrganizer) {
      void dispatch(fetchOrganizerPayoutStatus());
    }
  }, [dispatch, eventId, staffRole, role, isOrganizer]);

  const paymentsReady = event?.payments_available === true;
  const payoutReady = payoutStatus?.payoutReady === true;

  return (
    <div className="space-y-6 animate-slide-up max-w-4xl">
      <MetaHelmet title={t("staffPortal.eventConsole.cobros.title")} />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            {t("staffPortal.eventConsole.cobros.title")}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("staffPortal.eventConsole.cobros.subtitle")}
          </p>
        </div>
        {event ? (
          <div className="flex flex-wrap gap-2">
            <Badge variant={paymentsReady ? "default" : "secondary"}>
              {paymentsReady
                ? t("staffPortal.eventConsole.cobros.paymentsReady")
                : t("staffPortal.eventConsole.cobros.paymentsBlocked")}
            </Badge>
            {isOrganizer ? (
              <Badge variant={payoutReady ? "default" : "secondary"}>
                {payoutReady
                  ? t("staffPortal.eventConsole.cobros.payoutReady")
                  : t("staffPortal.eventConsole.cobros.payoutPending")}
              </Badge>
            ) : null}
          </div>
        ) : null}
      </div>

      <PortalErrorAlert
        error={payoutStatusError}
        onRetry={() => {
          if (isOrganizer) void dispatch(fetchOrganizerPayoutStatus());
        }}
      />

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-border bg-card/50 p-4">
          <p className="text-xs text-muted-foreground">
            {t("staffPortal.eventHub.statRevenue")}
          </p>
          <p className="mt-1 text-2xl font-bold text-primary">
            {loadingEventHubSummary && !eventHubSummary
              ? "—"
              : `$${((eventHubSummary?.revenue_cents ?? 0) / 100).toLocaleString(numLocale)}`}
          </p>
        </div>
        <div className="rounded-2xl border border-border bg-card/50 p-4">
          <p className="text-xs text-muted-foreground">
            {t("staffPortal.eventHub.statConfirmed")}
          </p>
          <p className="mt-1 text-2xl font-bold">
            {loadingEventHubSummary && !eventHubSummary
              ? "—"
              : (eventHubSummary?.confirmed_count ?? 0)}
          </p>
        </div>
        <div className="rounded-2xl border border-border bg-card/50 p-4">
          <p className="text-xs text-muted-foreground">
            {t("staffPortal.eventConsole.cobros.eventFilter")}
          </p>
          <p className="mt-1 text-sm font-semibold truncate">
            {event?.title ?? `#${eventId}`}
          </p>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-2xl border border-border bg-card/50 p-5 space-y-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
            {payoutReady ? (
              <CheckCircle2 className="h-5 w-5" />
            ) : (
              <AlertTriangle className="h-5 w-5" />
            )}
          </div>
          <h2 className="font-semibold">
            {t("staffPortal.eventConsole.cobros.payoutsTitle")}
          </h2>
          <p className="text-sm text-muted-foreground">
            {loadingPayoutStatus && isOrganizer
              ? t("staffPortal.payouts.loading")
              : t("staffPortal.eventConsole.cobros.payoutsHint")}
          </p>
          <Button asChild variant="outline" size="sm">
            <Link to="/staff/payouts">
              <Banknote className="mr-2 h-3.5 w-3.5" />
              {t("staffPortal.eventConsole.cobros.openPayouts")}
              <ExternalLink className="ml-2 h-3.5 w-3.5" />
            </Link>
          </Button>
        </div>

        <div className="rounded-2xl border border-border bg-card/50 p-5 space-y-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent/15 text-accent">
            <CreditCard className="h-5 w-5" />
          </div>
          <h2 className="font-semibold">
            {t("staffPortal.eventConsole.cobros.paymentsTitle")}
          </h2>
          <p className="text-sm text-muted-foreground">
            {t("staffPortal.eventConsole.cobros.paymentsHintScoped")}
          </p>
          <Button asChild size="sm">
            <Link to={eventConsolePaymentsPath(eventId)}>
              {t("staffPortal.eventConsole.cobros.openPaymentsFiltered")}
              <ExternalLink className="ml-2 h-3.5 w-3.5" />
            </Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
