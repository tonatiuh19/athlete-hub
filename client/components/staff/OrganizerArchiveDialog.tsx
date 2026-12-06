import { useEffect } from "react";
import { Link } from "react-router-dom";
import { useFormik } from "formik";
import * as Yup from "yup";
import { format } from "date-fns";
import { useTranslation } from "react-i18next";
import {
  AlertTriangle,
  Archive,
  CalendarX,
  EyeOff,
  History,
  Loader2,
  LogOut,
  RotateCcw,
  ShieldBan,
} from "lucide-react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  archiveStaffOrganizer,
  fetchOrganizerArchiveImpact,
} from "@/store/slices/staffPortalSlice";
import { archiveConfirmationMatches } from "@shared/organizerStanding";
import { getDateFnsLocale } from "@/utils/dateLocale";

interface OrganizerArchiveDialogProps {
  organizerId: number;
  organizerName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onArchived: () => void;
}

function Consequence({ icon: Icon, children }: { icon: typeof EyeOff; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-3 text-sm">
      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
        <Icon className="h-4 w-4" />
      </span>
      <span className="text-foreground/90">{children}</span>
    </li>
  );
}

/**
 * Archive confirmation: loads what will happen, blocks when athletes hold upcoming spots,
 * and requires typing the organizer's name before the destructive button unlocks.
 */
export default function OrganizerArchiveDialog({
  organizerId,
  organizerName,
  open,
  onOpenChange,
  onArchived,
}: OrganizerArchiveDialogProps) {
  const { t, i18n } = useTranslation();
  const dispatch = useAppDispatch();
  const { organizerArchiveImpact, loadingOrganizerArchiveImpact, organizerArchiveError, archivingOrganizer } =
    useAppSelector((s) => s.staffPortal);
  const impact = organizerArchiveImpact?.organizer.id === organizerId ? organizerArchiveImpact.impact : null;
  const dateLocale = getDateFnsLocale(i18n.language);

  const form = useFormik({
    initialValues: { confirmName: "" },
    validationSchema: Yup.object({
      confirmName: Yup.string()
        .required(t("staffPortal.archive.confirmRequired"))
        .test("matches", t("staffPortal.archive.confirmMismatch"), (v) =>
          archiveConfirmationMatches(organizerName, v ?? ""),
        ),
    }),
    onSubmit: async ({ confirmName }) => {
      const result = await dispatch(archiveStaffOrganizer({ organizerId, confirmName }));
      if (archiveStaffOrganizer.fulfilled.match(result)) {
        onOpenChange(false);
        onArchived();
      } else {
        // Situation may have changed (new registration) — refresh what we show.
        void dispatch(fetchOrganizerArchiveImpact({ organizerId }));
      }
    },
  });

  useEffect(() => {
    if (!open) return;
    form.resetForm();
    void dispatch(fetchOrganizerArchiveImpact({ organizerId }));
    // resetForm is stable enough; re-run only when the dialog opens for an organizer.
  }, [open, organizerId, dispatch]);

  const nameMatches = archiveConfirmationMatches(organizerName, form.values.confirmName);
  const canArchive = Boolean(impact && !impact.blocked && nameMatches && !archivingOrganizer);

  return (
    <AlertDialog open={open} onOpenChange={(o) => !archivingOrganizer && onOpenChange(o)}>
      <AlertDialogContent className="max-h-[min(92dvh,760px)] overflow-y-auto sm:max-w-lg">
        <AlertDialogHeader>
          <div className="mx-auto mb-1 flex h-12 w-12 items-center justify-center rounded-2xl bg-destructive/10 text-destructive sm:mx-0">
            <Archive className="h-6 w-6" />
          </div>
          <AlertDialogTitle>{t("staffPortal.archive.title", { name: organizerName })}</AlertDialogTitle>
          <AlertDialogDescription>{t("staffPortal.archive.subtitle")}</AlertDialogDescription>
        </AlertDialogHeader>

        {loadingOrganizerArchiveImpact || (!impact && !organizerArchiveError) ? (
          <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            {t("staffPortal.archive.loadingImpact")}
          </div>
        ) : null}

        {impact?.blocked ? (
          <div className="space-y-3 rounded-2xl border border-destructive/30 bg-destructive/5 p-4" role="alert">
            <p className="flex items-center gap-2 text-sm font-semibold text-destructive">
              <AlertTriangle className="h-4 w-4" />
              {t("staffPortal.archive.blockedTitle")}
            </p>
            <p className="text-sm text-foreground/80">{t("staffPortal.archive.blockedBody")}</p>
            <ul className="space-y-1.5">
              {impact.eventsWithRegistrations.map((ev) => (
                <li key={ev.id} className="flex items-center justify-between gap-3 rounded-xl bg-background/70 px-3 py-2 text-sm">
                  <Link to={`/staff/events/${ev.id}/overview`} className="min-w-0 truncate font-medium hover:text-primary hover:underline">
                    {ev.title}
                  </Link>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {format(new Date(ev.start_date), "d MMM yyyy", { locale: dateLocale })} ·{" "}
                    {t("staffPortal.archive.confirmedCount", { count: ev.confirmed })}
                  </span>
                </li>
              ))}
            </ul>
            <p className="text-xs text-muted-foreground">{t("staffPortal.archive.blockedHint")}</p>
          </div>
        ) : null}

        {impact ? (
          <div className="space-y-2">
            <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground">
              {t("staffPortal.archive.whatHappens")}
            </p>
            <ul className="space-y-2.5">
              <Consequence icon={LogOut}>
                {t("staffPortal.archive.teamSignedOut", { count: impact.activeMembers })}
              </Consequence>
              <Consequence icon={EyeOff}>
                {t("staffPortal.archive.eventsHidden", { count: impact.upcomingPublishedEvents })}
              </Consequence>
              <Consequence icon={CalendarX}>
                {t("staffPortal.archive.draftsFrozen", { count: impact.draftEvents })}
              </Consequence>
              <Consequence icon={History}>
                {t("staffPortal.archive.historyKept", {
                  events: impact.pastEvents,
                  registrations: impact.totalConfirmedRegistrations,
                })}
              </Consequence>
              <Consequence icon={ShieldBan}>{t("staffPortal.archive.paymentsNote")}</Consequence>
              <Consequence icon={RotateCcw}>{t("staffPortal.archive.reversible")}</Consequence>
            </ul>
          </div>
        ) : null}

        {organizerArchiveError ? (
          <p className="rounded-xl border border-destructive/20 bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert">
            {organizerArchiveError}
          </p>
        ) : null}

        {impact && !impact.blocked ? (
          <form id="organizer-archive-form" onSubmit={form.handleSubmit} className="space-y-2">
            <Label htmlFor="archive-confirm-name" className="text-sm">
              {t("staffPortal.archive.confirmLabel")}{" "}
              <span className="select-all font-mono font-semibold text-foreground">{organizerName}</span>
            </Label>
            <Input
              id="archive-confirm-name"
              name="confirmName"
              autoComplete="off"
              value={form.values.confirmName}
              onChange={form.handleChange}
              onBlur={form.handleBlur}
              aria-invalid={Boolean(form.touched.confirmName && form.errors.confirmName)}
              placeholder={organizerName}
            />
            {form.touched.confirmName && form.errors.confirmName ? (
              <p className="text-xs text-destructive">{form.errors.confirmName}</p>
            ) : null}
          </form>
        ) : null}

        <AlertDialogFooter>
          <AlertDialogCancel disabled={archivingOrganizer}>{t("staffPortal.archive.cancel")}</AlertDialogCancel>
          {impact && !impact.blocked ? (
            <Button type="submit" form="organizer-archive-form" variant="destructive" disabled={!canArchive}>
              {archivingOrganizer ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Archive className="mr-2 h-4 w-4" />}
              {t("staffPortal.archive.confirmButton")}
            </Button>
          ) : null}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
