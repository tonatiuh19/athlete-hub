import { QRCodeSVG } from "qrcode.react";
import { Mail, MessageCircleQuestion, Phone } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { RegistrationItem } from "@shared/api";

interface RegistrationQrDialogProps {
  registration: RegistrationItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export default function RegistrationQrDialog({
  registration,
  open,
  onOpenChange,
}: RegistrationQrDialogProps) {
  const { t } = useTranslation();

  if (!registration) return null;

  const fullName = [registration.athlete_first_name, registration.athlete_last_name]
    .map((p) => (p ?? "").trim())
    .filter(Boolean)
    .join(" ");
  const answers = registration.answers ?? [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md max-h-[92dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("athletePortal.registrations.qrTitle")}</DialogTitle>
          <DialogDescription>{registration.event_title}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col items-center gap-4 py-2">
          <div className="rounded-2xl bg-white p-4 shadow-inner">
            <QRCodeSVG
              value={registration.qr_code_token}
              size={220}
              level="M"
              includeMargin
            />
          </div>
          {fullName || registration.category_name ? (
            <div className="text-center" data-testid="qr-dialog-identity">
              {fullName ? (
                <p className="text-lg font-bold leading-tight text-foreground">{fullName}</p>
              ) : null}
              {registration.category_name ? (
                <p className="mt-1 inline-flex rounded-full bg-primary/10 px-3 py-0.5 text-xs font-semibold text-primary">
                  {registration.category_name}
                </p>
              ) : null}
            </div>
          ) : null}
          <div className="text-center space-y-1">
            <p className="text-xs uppercase tracking-widest text-muted-foreground">
              {t("athletePortal.registrations.folio")}
            </p>
            <p className="font-mono font-bold text-primary text-lg">
              {registration.registration_number}
            </p>
            {registration.bib_number ? (
              <p className="text-sm text-muted-foreground">
                {t("athletePortal.registrations.bib")} {registration.bib_number}
              </p>
            ) : null}
          </div>
          <p className="text-xs text-center text-muted-foreground max-w-xs">
            {t("athletePortal.registrations.qrHint")}
          </p>
          {answers.length > 0 ? (
            <div
              className="w-full rounded-xl border border-border bg-muted/40 p-3 text-left animate-in fade-in slide-in-from-bottom-2"
              data-testid="qr-dialog-answers"
            >
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {t("athletePortal.registrations.answersTitle")}
              </p>
              <dl className="mt-2 space-y-1.5">
                {answers.map((a) => (
                  <div key={a.label} className="flex flex-wrap gap-x-2 text-sm">
                    <dt className="font-medium text-foreground">{a.label}:</dt>
                    <dd className="text-muted-foreground break-words">{a.value}</dd>
                  </div>
                ))}
              </dl>
              <div className="mt-3 flex items-start gap-2 rounded-lg bg-background/70 p-2 text-xs text-muted-foreground">
                <MessageCircleQuestion className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                <div className="space-y-1">
                  <p>{t("athletePortal.registrations.answersContactOrganizer")}</p>
                  {registration.organizer_name ? (
                    <p className="font-medium text-foreground">{registration.organizer_name}</p>
                  ) : null}
                  {registration.organizer_email ? (
                    <a
                      href={`mailto:${registration.organizer_email}`}
                      className="inline-flex items-center gap-1 text-primary hover:underline break-all"
                    >
                      <Mail className="h-3 w-3" /> {registration.organizer_email}
                    </a>
                  ) : null}
                  {registration.organizer_phone ? (
                    <a
                      href={`tel:${registration.organizer_phone}`}
                      className="ml-3 inline-flex items-center gap-1 text-primary hover:underline"
                    >
                      <Phone className="h-3 w-3" /> {registration.organizer_phone}
                    </a>
                  ) : null}
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
