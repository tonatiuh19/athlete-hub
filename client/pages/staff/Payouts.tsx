import { useEffect } from "react";
import { Navigate, useSearchParams } from "react-router-dom";
import { Banknote } from "lucide-react";
import { useTranslation } from "react-i18next";
import MetaHelmet from "@/components/MetaHelmet";
import StaffPayoutSetupWizard from "@/components/staff/StaffPayoutSetupWizard";
import StaffPageHeader from "@/components/staff/StaffPageHeader";
import { StaffFormSkeleton } from "@/components/staff/skeletons/StaffSkeletons";
import { useToast } from "@/hooks/use-toast";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { cn } from "@/lib/utils";
import { canAccessStaffPayouts } from "@/utils/staffNav";
import {
  fetchOrganizerPayoutStatus,
  syncOrganizerPayouts,
} from "@/store/slices/staffPortalSlice";
import { pageContainerClass } from "@/components/layouts/PageContainer";

export default function StaffPayouts() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const dispatch = useAppDispatch();
  const [searchParams] = useSearchParams();
  const { role, user } = useAppSelector((s) => s.staffAuth);
  const {
    payoutStatus,
    loadingPayoutStatus,
    payoutStatusError,
  } = useAppSelector((s) => s.staffPortal);

  const organizerRole = user?.type === "organizer" ? user.role : undefined;
  const canAccess = canAccessStaffPayouts(role === "admin", organizerRole);

  useEffect(() => {
    if (!canAccess) return;
    void dispatch(fetchOrganizerPayoutStatus());
  }, [dispatch, canAccess]);

  useEffect(() => {
    if (!canAccess) return;
    const connect = searchParams.get("connect");
    if (connect === "return" || connect === "refresh") {
      void dispatch(syncOrganizerPayouts());
    }
    const mp = searchParams.get("mp");
    if (mp === "connected") {
      void dispatch(fetchOrganizerPayoutStatus());
      toast({ title: t("staffPortal.payouts.mpConnected") });
    } else if (mp === "error") {
      toast({
        variant: "destructive",
        title: t("staffPortal.payouts.mpConnectError"),
      });
    }
  }, [canAccess, dispatch, searchParams, t, toast]);

  if (!canAccess || !role) {
    return <Navigate to="/staff" replace />;
  }

  return (
    <div
      className={cn(
        // Setup steps read best narrow; once ready the page becomes a payouts dashboard.
        pageContainerClass(payoutStatus?.payoutReady ? "wide" : "narrow"),
        "space-y-6",
      )}
    >
      <MetaHelmet
        title={t("staffPortal.payouts.title")}
        description={t("staffPortal.payouts.subtitle")}
      />

      <StaffPageHeader
        icon={Banknote}
        title={t("staffPortal.payouts.title")}
        subtitle={t("staffPortal.payouts.subtitle")}
      />

      {loadingPayoutStatus && !payoutStatus ? (
        <div className="card-sport p-5 sm:p-6" aria-busy="true">
          <StaffFormSkeleton fields={5} />
        </div>
      ) : null}

      {payoutStatusError ? (
        <p className="text-sm text-destructive">{payoutStatusError}</p>
      ) : null}

      {payoutStatus ? <StaffPayoutSetupWizard payoutStatus={payoutStatus} /> : null}
    </div>
  );
}
