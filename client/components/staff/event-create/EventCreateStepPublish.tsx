import { useTranslation } from "react-i18next";
import { AlertTriangle, ArrowRight, CheckCircle2, Circle, Rocket } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import {
  computeEventPublishReadiness,
  type EventPublishReadiness,
} from "@/components/staff/StaffEventPublishChecklist";
import type { StaffEventCategory, StaffEventDetail } from "@shared/api";
import { cn } from "@/lib/utils";

export interface EventCreateStepPublishProps {
  event: StaffEventDetail;
  categories: StaffEventCategory[];
  payoutReady?: boolean | null;
  waiverCount: number;
  hasCourse: boolean;
  publishing: boolean;
  publishError?: string | null;
  onPublish: () => void;
  /** Wizard only — link out to the full editor. Omit when already in the console. */
  advancedEditPath?: string;
  /** Jump to where a pending launch item is fixed (wizard step or payout setup). */
  onFix?: (item: PublishCheckItem) => void;
}

export type PublishCheckItem = "details" | "location" | "categories" | "payouts";

function readinessRows(readiness: EventPublishReadiness, t: (k: string) => string) {
  const rows: { id: PublishCheckItem; ok: boolean; label: string }[] = [
    {
      id: "details",
      ok: readiness.hasTitle && readiness.hasSport && readiness.hasStartDate,
      label: t("staffPortal.eventCreate.publish.checkDetails"),
    },
    {
      id: "location",
      ok: readiness.hasLocation,
      label: t("staffPortal.eventCreate.publish.checkLocation"),
    },
    {
      id: "categories",
      ok: readiness.hasCategory,
      label: t("staffPortal.eventCreate.publish.checkCategories"),
    },
  ];
  if (readiness.payoutReady !== undefined && readiness.payoutReady !== null) {
    rows.push({
      id: "payouts",
      ok: readiness.payoutReady,
      label: t("staffPortal.eventCreate.publish.checkPayouts"),
    });
  }
  return rows;
}

export default function EventCreateStepPublish({
  event,
  categories,
  payoutReady,
  waiverCount,
  hasCourse,
  publishing,
  publishError,
  onPublish,
  advancedEditPath,
  onFix,
}: EventCreateStepPublishProps) {
  const { t } = useTranslation();

  const readiness = computeEventPublishReadiness({
    title: event.title,
    sportTypeId: event.sport_type_id,
    startDate: event.start_date,
    categoryCount: categories.filter((c) => c.is_active !== 0).length,
    heroUrl: event.hero_image_url,
    locationLat: event.location_lat,
    locationLng: event.location_lng,
    hasWaiver: waiverCount > 0 || Boolean(event.requires_waiver),
    hasCourse,
    hasPaidCategories: categories.some((c) => c.price_cents > 0),
    payoutReady,
  });

  const rows = readinessRows(readiness, t);
  const allRequired = rows.every((r) => r.ok);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold">
          {t("staffPortal.eventCreate.wizardSteps.publish.formTitle")}
        </h2>
        <p className="text-sm text-muted-foreground mt-1">
          {t("staffPortal.eventCreate.wizardSteps.publish.formHint")}
        </p>
      </div>

      <ul className="space-y-2">
        {rows.map((row) => (
          <li
            key={row.label}
            className={cn(
              "flex items-center gap-2 rounded-lg px-3 py-2 text-sm",
              row.ok ? "bg-success/10 text-foreground" : "bg-muted/50 text-muted-foreground",
            )}
          >
            {row.ok ? (
              <CheckCircle2 className="h-4 w-4 text-success shrink-0" />
            ) : (
              <Circle className="h-4 w-4 shrink-0" />
            )}
            <span className="min-w-0 flex-1">{row.label}</span>
            {!row.ok && onFix ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-8 shrink-0 text-primary"
                onClick={() => onFix(row.id)}
              >
                {t("staffPortal.eventCreate.publish.fixIt")}
                <ArrowRight className="h-3.5 w-3.5 ml-1" />
              </Button>
            ) : null}
          </li>
        ))}
      </ul>

      {!allRequired ? (
        <div className="rounded-xl border border-border bg-muted/30 px-3 py-2.5 flex gap-2 text-sm text-muted-foreground">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-primary" />
          <p>{t("staffPortal.eventCreate.publish.notReady")}</p>
        </div>
      ) : null}

      {publishError ? (
        <p className="text-sm text-destructive" role="alert">
          {t(publishError, { defaultValue: publishError })}
        </p>
      ) : null}

      <div className="flex flex-col sm:flex-row gap-3">
        <Button
          type="button"
          className="flex-1 h-12"
          disabled={!allRequired || publishing}
          onClick={onPublish}
        >
          <Rocket className="h-4 w-4 mr-2" />
          {publishing
            ? t("staffPortal.eventEdit.submittingApproval")
            : t("staffPortal.eventEdit.submitForApproval")}
        </Button>
        {advancedEditPath ? (
          <Button type="button" variant="outline" className="h-12" asChild>
            <Link to={advancedEditPath}>{t("staffPortal.eventSetup.advancedEdit")}</Link>
          </Button>
        ) : null}
      </div>
      {advancedEditPath ? (
        <p className="text-xs text-muted-foreground">
          {t("staffPortal.eventCreate.publish.advancedHint")}
        </p>
      ) : null}
    </div>
  );
}
