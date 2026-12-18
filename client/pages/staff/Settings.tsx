import { ShieldCheck, Building2, Mail } from "lucide-react";
import { useTranslation } from "react-i18next";
import MetaHelmet from "@/components/MetaHelmet";
import StaffPageHeader from "@/components/staff/StaffPageHeader";
import { useAppSelector } from "@/store/hooks";
import PreferenceControls from "@/components/PreferenceControls";
import PageContainer from "@/components/layouts/PageContainer";

export default function StaffSettings() {
  const { t } = useTranslation();
  const { user, role } = useAppSelector((s) => s.staffAuth);
  const isAdmin = role === "admin";

  return (
    <PageContainer width="narrow" className="space-y-6">
      <MetaHelmet
        title={t("staffPortal.settings.title")}
        description={t("staffPortal.settings.subtitle")}
      />
      <StaffPageHeader
        title={t("staffPortal.settings.title")}
        subtitle={t("staffPortal.settings.subtitle")}
      />

      <div className="card-sport p-6 space-y-4">
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-cyan/10 border border-cyan/25 flex items-center justify-center">
            {isAdmin ? (
              <ShieldCheck className="w-7 h-7 text-primary" />
            ) : (
              <Building2 className="w-7 h-7 text-primary" />
            )}
          </div>
          <div>
            <h2 className="text-lg font-bold">
              {user?.firstName} {user?.lastName}
            </h2>
            <p className="text-sm text-muted-foreground capitalize">
              {isAdmin ? t("staffPortal.nav.admin") : t("staffPortal.nav.organizer")} ·{" "}
              {user?.role?.replace(/_/g, " ")}
            </p>
          </div>
        </div>
        {user?.email ? (
          <div className="flex items-center gap-3 text-sm pt-2 border-t border-border">
            <Mail className="w-4 h-4 text-primary shrink-0" />
            <span>{user.email}</span>
          </div>
        ) : null}
      </div>

      <PreferenceControls />

      <p className="text-xs text-muted-foreground text-center">
        {t("staffPortal.settings.accountNote")}
      </p>
    </PageContainer>
  );
}
