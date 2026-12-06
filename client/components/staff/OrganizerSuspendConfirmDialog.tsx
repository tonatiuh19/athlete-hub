import { useTranslation } from "react-i18next";
import { EyeOff, Loader2, LogOut, PauseCircle, RotateCcw, ShieldAlert } from "lucide-react";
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

interface OrganizerSuspendConfirmDialogProps {
  open: boolean;
  organizerName: string;
  nextStatus: "suspended" | "inactive";
  saving: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

/** Shown before saving a status that locks the organization out (suspended / inactive). */
export default function OrganizerSuspendConfirmDialog({
  open,
  organizerName,
  nextStatus,
  saving,
  onCancel,
  onConfirm,
}: OrganizerSuspendConfirmDialogProps) {
  const { t } = useTranslation();
  const items = [
    { icon: LogOut, text: t("staffPortal.suspend.teamSignedOut") },
    { icon: EyeOff, text: t("staffPortal.suspend.eventsHidden") },
    { icon: PauseCircle, text: t("staffPortal.suspend.checkoutPaused") },
    { icon: RotateCcw, text: t("staffPortal.suspend.reversible") },
  ];
  return (
    <AlertDialog open={open} onOpenChange={(o) => !o && !saving && onCancel()}>
      <AlertDialogContent className="sm:max-w-md">
        <AlertDialogHeader>
          <div className="mx-auto mb-1 flex h-12 w-12 items-center justify-center rounded-2xl bg-destructive/10 text-destructive sm:mx-0">
            <ShieldAlert className="h-6 w-6" />
          </div>
          <AlertDialogTitle>
            {t(`staffPortal.suspend.title_${nextStatus}`, { name: organizerName })}
          </AlertDialogTitle>
          <AlertDialogDescription>{t("staffPortal.suspend.subtitle")}</AlertDialogDescription>
        </AlertDialogHeader>
        <ul className="space-y-2.5">
          {items.map(({ icon: Icon, text }) => (
            <li key={text} className="flex items-start gap-3 text-sm">
              <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                <Icon className="h-4 w-4" />
              </span>
              <span className="text-foreground/90">{text}</span>
            </li>
          ))}
        </ul>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={saving}>{t("staffPortal.archive.cancel")}</AlertDialogCancel>
          <Button variant="destructive" onClick={onConfirm} disabled={saving}>
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            {t(`staffPortal.suspend.confirm_${nextStatus}`)}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
