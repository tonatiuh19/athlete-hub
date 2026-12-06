import { useFormik } from "formik";
import * as Yup from "yup";
import { ExternalLink, FileText, Loader2, ShieldCheck } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { EventWaiverPublic, WaiverSignatureInput } from "@shared/api";
import { WAIVER_ACCEPTANCE_SIGNATURE } from "@shared/waiverConstants";
import { sanitizeHtml } from "@/utils/sanitizeHtml";
import { Button } from "@/components/ui/button";
import WaiverPdfViewer from "@/components/events/registration/waiver/WaiverPdfViewer";
import { waiverPdfSrc } from "@/utils/waiverPdf";
import WizardBackButton from "@/components/events/registration/WizardBackButton";
import WizardStickyFooter from "@/components/events/registration/WizardStickyFooter";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { waiverAcceptanceCoversAll } from "@/utils/waiverAcceptance";

interface WizardWaiverStepProps {
  waivers: EventWaiverPublic[];
  onAccepted: (signatures: WaiverSignatureInput[]) => void;
  /** Return to the previous wizard step (hidden when absent). */
  onBack?: () => void;
  /** Staff editor: show athlete UX without completing registration. */
  preview?: boolean;
  /** Signatures already given (e.g. after "Atrás") — re-opens ticked. */
  acceptedSignatures?: WaiverSignatureInput[] | null;
}

export default function WizardWaiverStep({
  waivers,
  onAccepted,
  onBack,
  preview = false,
  acceptedSignatures,
}: WizardWaiverStepProps) {
  const { t } = useTranslation();
  const multiple = waivers.length > 1;
  const alreadyAccepted =
    !preview && waiverAcceptanceCoversAll(waivers, acceptedSignatures);

  const formik = useFormik({
    initialValues: {
      accepted: alreadyAccepted,
    },
    // Re-tick when stored acceptance arrives (e.g. restored session).
    enableReinitialize: true,
    validationSchema: Yup.object({
      accepted: Yup.boolean().oneOf(
        [true],
        multiple
          ? t("registrationWizard.waiver.mustAcceptAll")
          : t("registrationWizard.waiver.mustAccept"),
      ),
    }),
    onSubmit: () => {
      if (preview) return;
      onAccepted(
        waivers.map((w) => ({
          waiverId: w.id,
          signature: WAIVER_ACCEPTANCE_SIGNATURE,
          waiverVersion: w.version,
        })),
      );
    },
  });

  if (waivers.length === 0) {
    if (!preview) return null;
    return (
      <p className="text-sm text-muted-foreground min-w-0 break-words">
        {t("registrationWizard.waiver.previewEmpty")}
      </p>
    );
  }

  const acceptId = preview ? "waiver-accepted-preview" : "waiver-accepted";
  // Submit lives in the portaled footer, outside this <form> in the DOM.
  const formId = preview ? "waiver-form-preview" : "waiver-form";

  return (
    <form
      id={formId}
      onSubmit={formik.handleSubmit}
      className="space-y-4 w-full min-w-0 max-w-full"
    >
      {preview ? (
        <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground rounded-md border border-border/60 bg-muted/30 px-2.5 py-1.5 leading-snug">
          {t("registrationWizard.waiver.previewBanner")}
        </p>
      ) : null}
      <div className="flex items-center gap-2 text-primary min-w-0">
        <ShieldCheck className="w-5 h-5 shrink-0" />
        <h3 className="font-semibold text-sm min-w-0 break-words">
          {multiple
            ? t("registrationWizard.waiver.titleMultiple", {
                count: waivers.length,
              })
            : waivers[0]?.title}
        </h3>
      </div>

      {multiple ? (
        <p className="text-xs text-muted-foreground">
          {t("registrationWizard.waiver.allRequiredHint")}
        </p>
      ) : null}

      {/* No inner scroll box: the wizard body is the only scroller (nested scroll was awkward on phones). */}
      <div className="space-y-4 min-w-0">
        {waivers.map((waiver, index) => (
          <div
            key={waiver.id}
            className="rounded-xl border border-border bg-muted/30 p-4 space-y-3 min-w-0 max-w-full"
          >
            {multiple ? (
              <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                {t("registrationWizard.waiver.itemLabel", { index: index + 1 })}
              </p>
            ) : null}
            {multiple ? (
              <h4 className="font-medium text-sm text-muted-foreground break-words">
                {waiver.title}
              </h4>
            ) : null}

            {(waiver.content_type === "html" ||
              waiver.content_type === "both") &&
            waiver.content_html?.trim() ? (
              <div
                className="text-sm text-muted-foreground prose prose-sm dark:prose-invert max-w-none min-w-0 break-words [&_table]:block [&_table]:overflow-x-auto [&_table]:max-w-full [&_img]:max-w-full [&_img]:h-auto"
                dangerouslySetInnerHTML={{
                  __html: sanitizeHtml(waiver.content_html),
                }}
              />
            ) : null}

            {(waiver.content_type === "pdf" ||
              waiver.content_type === "both") &&
            waiver.pdf_url ? (
              waiverPdfSrc(waiver) ? (
                <WaiverPdfViewer
                  src={waiverPdfSrc(waiver)!}
                  originalUrl={waiver.pdf_url}
                  title={waiver.title}
                />
              ) : (
                // Unsaved staff draft with a remote URL: no proxy id yet.
                <a
                  href={waiver.pdf_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 text-sm text-primary hover:underline min-w-0 break-words"
                >
                  <FileText className="w-4 h-4 shrink-0" />
                  {t("registrationWizard.waiver.openPdfNewTab")}
                  <ExternalLink className="w-3 h-3 shrink-0" />
                </a>
              )
            ) : null}

            <p className="text-xs text-muted-foreground">
              {t("registrationWizard.waiver.version", {
                version: waiver.version,
              })}
            </p>
          </div>
        ))}
      </div>

      <div
        className={cn(
          "space-y-2 min-w-0 rounded-xl border p-3 transition-colors duration-300",
          formik.values.accepted
            ? "border-accent/40 bg-accent/5"
            : "border-transparent",
        )}
      >
        <div className="flex items-start gap-3 min-w-0">
          <Checkbox
            id={acceptId}
            checked={formik.values.accepted}
            onCheckedChange={(v) =>
              formik.setFieldValue("accepted", v === true)
            }
            className="mt-0.5"
          />
          <Label
            htmlFor={acceptId}
            className="flex-1 text-sm leading-snug cursor-pointer min-w-0"
          >
            {multiple
              ? t("registrationWizard.waiver.acceptAllLabel")
              : t("registrationWizard.waiver.acceptLabel")}
          </Label>
          {formik.values.accepted ? (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-accent/15 px-2 py-0.5 text-[11px] font-semibold text-accent animate-in fade-in-0 zoom-in-95 duration-300">
              <ShieldCheck className="h-3.5 w-3.5" />
              {t("registrationWizard.waiver.acceptedBadge")}
            </span>
          ) : null}
        </div>
        <p className="text-xs text-muted-foreground pl-7 leading-snug">
          {t("registrationWizard.waiver.tribooDisclaimer")}
        </p>
      </div>
      {formik.touched.accepted && formik.errors.accepted ? (
        <p className="text-xs text-destructive">{formik.errors.accepted}</p>
      ) : null}

      <WizardStickyFooter sticky={!preview}>
        {onBack && !preview ? (
          <WizardBackButton onClick={onBack} className="h-11" />
        ) : null}
        <Button
          type="submit"
          form={formId}
          className="flex-1 h-11"
          // Enabled only once the waiver is accepted (athletes and staff preview).
          disabled={formik.isSubmitting || !formik.values.accepted}
        >
          {formik.isSubmitting ? (
            <Loader2 className="w-4 h-4 animate-spin mr-2" />
          ) : null}
          {preview
            ? t("registrationWizard.waiver.previewContinue")
            : t("registrationWizard.waiver.continue")}
        </Button>
      </WizardStickyFooter>
      {preview && formik.values.accepted ? (
        <p className="text-xs text-accent text-center leading-snug">
          {t("registrationWizard.waiver.previewSignedHint")}
        </p>
      ) : null}
    </form>
  );
}
