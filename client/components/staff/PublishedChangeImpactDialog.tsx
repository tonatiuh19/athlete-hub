import { useEffect, useState } from "react";
import { useFormik } from "formik";
import * as Yup from "yup";
import { useTranslation } from "react-i18next";
import {
  ArrowRight,
  BellRing,
  ChevronDown,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  Users,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { useAppSelector } from "@/store/hooks";
import {
  changeBlockMessage,
  changeFieldLabel,
  formatChangeValue,
} from "@/utils/formatEventChange";
import type { EventChangeImpactResponse } from "@shared/api";
import { cn } from "@/lib/utils";

export interface PublishedChangeConfirm {
  notify_athletes: boolean;
  force: boolean;
}

interface PublishedChangeImpactDialogProps {
  open: boolean;
  impact: EventChangeImpactResponse | null;
  /** Admins / super admins may override blocks ("Forzar (admin)"). */
  canForce: boolean;
  saving: boolean;
  onCancel: () => void;
  onConfirm: (choice: PublishedChangeConfirm) => void;
}

/**
 * Confirmation before saving a PUBLISHED event (or one of its categories) when the change reaches
 * registered athletes: old → new diff (event timezone), affected registrants, optional email
 * notice, and the block rules the server also enforces (organizers stop here; admins may force).
 */
export default function PublishedChangeImpactDialog({
  open,
  impact,
  canForce,
  saving,
  onCancel,
  onConfirm,
}: PublishedChangeImpactDialogProps) {
  const { t, i18n } = useTranslation();
  const sportTypes = useAppSelector((s) => s.marketplace.sportTypes);
  const [namesOpen, setNamesOpen] = useState(false);
  const blocked = impact?.blocked ?? [];
  const hasBlocks = blocked.length > 0;
  const confirmed = impact?.affected.confirmed ?? 0;
  const timeZone = impact?.timezone ?? "America/Mexico_City";

  const formik = useFormik<PublishedChangeConfirm>({
    initialValues: { notify_athletes: Boolean(impact?.notify_default), force: false },
    validationSchema: Yup.object({
      notify_athletes: Yup.boolean(),
      force: hasBlocks
        ? Yup.boolean().oneOf([true], t("staffPortal.changeImpact.forceRequired"))
        : Yup.boolean(),
    }),
    enableReinitialize: true,
    onSubmit: (values) => onConfirm(values),
  });

  useEffect(() => {
    if (!open) setNamesOpen(false);
  }, [open]);

  const blockedForOrganizer = hasBlocks && !canForce;
  const fmt = { t, language: i18n.language, timeZone, sportTypes };

  return (
    <Dialog open={open} onOpenChange={(o) => (!o && !saving ? onCancel() : undefined)}>
      <DialogContent
        className="max-w-lg w-[calc(100vw-1.5rem)] max-h-[90dvh] overflow-y-auto p-0 gap-0"
        data-testid="published-change-dialog"
      >
        <form onSubmit={formik.handleSubmit}>
          <DialogHeader className="px-5 pt-5 pb-3 text-left space-y-2">
            <div className="flex items-center gap-3">
              <span
                className={cn(
                  "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl",
                  hasBlocks ? "bg-destructive/10 text-destructive" : "bg-primary/10 text-primary",
                )}
              >
                {hasBlocks ? <ShieldAlert className="h-5 w-5" /> : <BellRing className="h-5 w-5" />}
              </span>
              <DialogTitle className="text-base leading-tight">
                {hasBlocks
                  ? t("staffPortal.changeImpact.titleBlocked")
                  : t("staffPortal.changeImpact.title")}
              </DialogTitle>
            </div>
            <DialogDescription className="text-sm">
              {t("staffPortal.changeImpact.subtitle")}
            </DialogDescription>
          </DialogHeader>

          <div className="px-5 pb-4 space-y-4">
            {impact && impact.changes.length > 0 ? (
              <ul className="space-y-2" data-testid="published-change-diff">
                {impact.changes.map((c, i) => (
                  <li
                    key={`${c.field}-${c.category_id ?? ""}-${i}`}
                    className="rounded-xl border border-border bg-muted/30 p-3 animate-in fade-in slide-in-from-bottom-1"
                    style={{ animationDelay: `${i * 40}ms` }}
                  >
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                      {changeFieldLabel(c, t)}
                    </p>
                    <div className="mt-1.5 flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2 text-sm">
                      <span className="text-muted-foreground line-through decoration-muted-foreground/60 break-words">
                        {formatChangeValue(c, c.old, fmt)}
                      </span>
                      <ArrowRight className="hidden sm:block h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                      <span className="font-semibold text-primary break-words">
                        {formatChangeValue(c, c.new, fmt)}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            ) : null}

            {impact ? (
              <div className="rounded-xl border border-border p-3 space-y-2" data-testid="published-change-affected">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <Users className="h-4 w-4 text-primary" />
                  <span className="font-semibold">
                    {t("staffPortal.changeImpact.confirmedCount", { count: confirmed })}
                  </span>
                  {impact.affected.pending > 0 ? (
                    <span className="rounded-full bg-secondary px-2 py-0.5 text-xs text-muted-foreground">
                      {t("staffPortal.changeImpact.pendingCount", { count: impact.affected.pending })}
                    </span>
                  ) : null}
                </div>
                {impact.affected.sample.length > 0 ? (
                  <Collapsible open={namesOpen} onOpenChange={setNamesOpen}>
                    <CollapsibleTrigger asChild>
                      <button
                        type="button"
                        className="flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                      >
                        {namesOpen
                          ? t("staffPortal.changeImpact.hideNames")
                          : t("staffPortal.changeImpact.showNames")}
                        <ChevronDown
                          className={cn("h-3.5 w-3.5 transition-transform", namesOpen && "rotate-180")}
                        />
                      </button>
                    </CollapsibleTrigger>
                    <CollapsibleContent className="mt-2">
                      <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-1 text-xs text-foreground/90">
                        {impact.affected.sample.map((name, i) => (
                          <li key={`${name}-${i}`} className="truncate">
                            {name}
                          </li>
                        ))}
                      </ul>
                      {impact.affected.more > 0 ? (
                        <p className="mt-1 text-xs text-muted-foreground">
                          {t("staffPortal.changeImpact.andMore", { count: impact.affected.more })}
                        </p>
                      ) : null}
                    </CollapsibleContent>
                  </Collapsible>
                ) : null}
              </div>
            ) : null}

            {hasBlocks ? (
              <div
                className="rounded-xl border border-destructive/40 bg-destructive/5 p-3 space-y-2"
                data-testid="published-change-blocks"
                role="alert"
              >
                <p className="text-sm font-semibold text-destructive">
                  {t("staffPortal.changeImpact.blockedHeading")}
                </p>
                <ul className="list-disc pl-5 space-y-1 text-sm text-foreground/90">
                  {blocked.map((b, i) => (
                    <li key={`${b.code}-${b.category_id ?? ""}-${i}`} data-code={b.code}>
                      {changeBlockMessage(b, { t, language: i18n.language, timeZone })}
                    </li>
                  ))}
                </ul>
                {blockedForOrganizer ? (
                  <p className="text-xs text-muted-foreground">
                    {t("staffPortal.changeImpact.blockedOrganizerHint")}
                  </p>
                ) : (
                  <label className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-background p-2 text-sm cursor-pointer">
                    <Checkbox
                      checked={formik.values.force}
                      onCheckedChange={(v) => void formik.setFieldValue("force", v === true)}
                      aria-label={t("staffPortal.changeImpact.forceLabel")}
                      data-testid="published-change-force"
                    />
                    <span>
                      <span className="font-semibold text-destructive">
                        {t("staffPortal.changeImpact.forceLabel")}
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {t("staffPortal.changeImpact.forceHint")}
                      </span>
                    </span>
                  </label>
                )}
                {formik.errors.force && formik.submitCount > 0 ? (
                  <p className="text-xs text-destructive">{formik.errors.force}</p>
                ) : null}
              </div>
            ) : null}

            {confirmed > 0 && !blockedForOrganizer ? (
              <label className="flex items-start gap-2 rounded-xl border border-accent/40 bg-accent/5 p-3 text-sm cursor-pointer">
                <Checkbox
                  checked={formik.values.notify_athletes}
                  onCheckedChange={(v) => void formik.setFieldValue("notify_athletes", v === true)}
                  aria-label={t("staffPortal.changeImpact.notifyLabel", { count: confirmed })}
                  data-testid="published-change-notify"
                />
                <span>
                  <span className="font-semibold">
                    {t("staffPortal.changeImpact.notifyLabel", { count: confirmed })}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {t("staffPortal.changeImpact.notifyHint")}
                  </span>
                </span>
              </label>
            ) : null}
          </div>

          <DialogFooter className="gap-2 border-t border-border px-5 py-3 flex-col-reverse sm:flex-row">
            <Button type="button" variant="outline" onClick={onCancel} disabled={saving}>
              {blockedForOrganizer
                ? t("staffPortal.changeImpact.back")
                : t("staffPortal.changeImpact.cancel")}
            </Button>
            {!blockedForOrganizer ? (
              <Button
                type="submit"
                disabled={saving || (hasBlocks && !formik.values.force)}
                className={cn(hasBlocks && "bg-destructive hover:bg-destructive/90")}
                data-testid="published-change-confirm"
              >
                {saving ? (
                  <Loader2 className="h-4 w-4 animate-spin mr-2" />
                ) : (
                  <ShieldCheck className="h-4 w-4 mr-2" />
                )}
                {hasBlocks
                  ? t("staffPortal.changeImpact.confirmForced")
                  : t("staffPortal.changeImpact.confirm")}
              </Button>
            ) : null}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
