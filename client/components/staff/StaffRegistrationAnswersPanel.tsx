import { useMemo, useState } from "react";
import { useFormik } from "formik";
import { format } from "date-fns";
import { Info, Loader2, Lock, PencilLine, Save, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import RegistrationFieldInput, {
  registrationFieldInputId,
} from "@/components/events/registration/RegistrationFieldInput";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { updateStaffRegistrationAnswers } from "@/store/slices/staffPortalSlice";
import { getDateFnsLocale } from "@/utils/dateLocale";
import { buildRegistrationFieldsYupSchema } from "@/utils/registrationFieldsFormik";
import { cn } from "@/lib/utils";
import type { NormalizedRegistrationField } from "@shared/registrationFields";
import type { StaffRegistrationDetailResponse, StaffRole } from "@shared/api";
import { displayAthleteEmail } from "@/utils/athleteEmailDisplay";

interface StaffRegistrationAnswersPanelProps {
  eventId: number;
  role: StaffRole;
  detail: StaffRegistrationDetailResponse;
  /** Organizer/admin with registration-ops permission */
  canEdit: boolean;
  onSaved?: () => void;
}

/** Read-only datum owned by the athlete account (name, email, gender, DOB). */
function AthleteOwnedField({ label, value, testId }: { label: string; value: string; testId?: string }) {
  return (
    <div className="min-w-0" data-testid={testId}>
      <p className="flex items-center gap-1 text-[11px] uppercase tracking-wide text-muted-foreground">
        <Lock className="h-3 w-3" aria-hidden />
        {label}
      </p>
      <p className="truncate text-sm font-medium text-foreground">{value || "—"}</p>
    </div>
  );
}

/**
 * "Respuestas de inscripción": athlete-owned profile data (read-only, with legend) + the event's
 * custom answers, which organizers/admins can edit anytime ("Editar respuestas").
 */
export default function StaffRegistrationAnswersPanel({
  eventId,
  role,
  detail,
  canEdit,
  onSaved,
}: StaffRegistrationAnswersPanelProps) {
  const { t, i18n } = useTranslation();
  const dispatch = useAppDispatch();
  const { toast } = useToast();
  const saving = useAppSelector(
    (s) => s.staffPortal.savingRegistrationAnswersId === detail.registration.id,
  );
  const [editing, setEditing] = useState(false);
  const [notifyAthlete, setNotifyAthlete] = useState(true);
  const reg = detail.registration;
  const dateLocale = getDateFnsLocale(i18n.language);

  const fields: NormalizedRegistrationField[] = useMemo(
    () =>
      (detail.editable_fields ?? []).map((f) => ({
        id: f.id,
        field_key: f.field_key,
        label: f.label,
        field_type: f.field_type,
        options_json: f.options_json ?? [],
        is_required: Boolean(f.is_required),
        sort_order: f.sort_order,
      })),
    [detail.editable_fields],
  );

  const initialValues = useMemo(() => {
    const byKey = new Map(detail.field_values.map((v) => [v.field_key, v.value_text ?? ""]));
    const values: Record<string, string | boolean> = {};
    for (const f of fields) {
      const stored = byKey.get(f.field_key) ?? "";
      values[f.field_key] = f.field_type === "checkbox" ? stored === "true" : stored;
    }
    return values;
  }, [detail.field_values, fields]);

  const validationSchema = useMemo(() => buildRegistrationFieldsYupSchema(fields, t), [fields, t]);

  const formik = useFormik<Record<string, string | boolean>>({
    initialValues,
    enableReinitialize: true,
    validationSchema,
    onSubmit: async (values, helpers) => {
      const result = await dispatch(
        updateStaffRegistrationAnswers({
          eventId,
          registrationId: reg.id,
          role,
          values,
          notifyAthlete: notifyAthlete && reg.status === "confirmed",
        }),
      );
      if (updateStaffRegistrationAnswers.fulfilled.match(result)) {
        const { changed_keys, email_sent, email_error } = result.payload;
        setEditing(false);
        toast({
          title:
            changed_keys.length === 0
              ? t("staffPortal.registrations.answersNoChanges")
              : t("staffPortal.registrations.answersSaved"),
          description:
            changed_keys.length === 0
              ? undefined
              : email_sent
                ? t("staffPortal.registrations.answersEmailSent", { email: displayAthleteEmail(reg.athlete_email, t, "") })
                : email_error
                  ? t("staffPortal.registrations.answersEmailFailed")
                  : undefined,
        });
        onSaved?.();
        return;
      }
      const payload = result.payload;
      if (payload?.fieldErrors) {
        const errs: Record<string, string> = {};
        for (const key of Object.keys(payload.fieldErrors)) {
          errs[key] = t("staffPortal.registrations.answersFieldInvalid");
        }
        helpers.setErrors(errs);
      }
      toast({
        variant: "destructive",
        title: t("staffPortal.registrations.answersSaveErrorTitle"),
        description: payload?.message ?? t("staffPortal.registrations.answersSaveFailed"),
      });
    },
  });

  const genderLabel = reg.athlete_gender
    ? t(`athletePortal.profile.gender.${reg.athlete_gender}`, { defaultValue: reg.athlete_gender })
    : "";
  const dobLabel = reg.athlete_date_of_birth
    ? format(new Date(`${reg.athlete_date_of_birth}T12:00:00`), "d MMM yyyy", { locale: dateLocale })
    : "";

  const display = (value: string | null | undefined, fileUrl?: string | null) =>
    value === "true" ? t("common.yes") : value === "false" ? t("common.no") : value || fileUrl || "—";

  const cancelEdit = () => {
    formik.resetForm();
    setEditing(false);
  };

  return (
    <section className="card-sport p-4 space-y-4" data-testid="registration-answers-panel">
      <div className="space-y-3">
        <h4 className="font-semibold text-sm">{t("staffPortal.registrations.athleteDataSection")}</h4>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <AthleteOwnedField
            label={t("staffPortal.registrations.athleteName")}
            value={`${reg.athlete_first_name ?? ""} ${reg.athlete_last_name ?? ""}`.trim()}
            testId="athlete-owned-name"
          />
          <AthleteOwnedField
            label={t("staffPortal.registrations.athleteEmailShort")}
            value={displayAthleteEmail(reg.athlete_email, t, "")}
            testId="athlete-owned-email"
          />
          <AthleteOwnedField label={t("athletePortal.profile.genderLabel")} value={genderLabel} testId="athlete-owned-gender" />
          <AthleteOwnedField
            label={t("staffPortal.registrations.export.columns.date_of_birth")}
            value={dobLabel}
            testId="athlete-owned-dob"
          />
        </div>
        <p
          className="flex items-start gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground"
          data-testid="athlete-owned-legend"
        >
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" aria-hidden />
          <span>
            {t("staffPortal.registrations.athleteOwnedLegend")}{" "}
            <span className="font-medium text-foreground">{t("staffPortal.registrations.athleteProfileDataLegend")}</span>
          </span>
        </p>
      </div>

      <div className="space-y-3 border-t border-border pt-4">
        <div className="flex items-center justify-between gap-2">
          <h4 className="font-semibold text-sm">{t("staffPortal.registrations.fieldsSection")}</h4>
          {canEdit && fields.length > 0 && !editing ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setEditing(true)}
              data-testid="edit-answers"
            >
              <PencilLine className="mr-1.5 h-4 w-4" />
              {t("staffPortal.registrations.editAnswers")}
            </Button>
          ) : null}
        </div>

        {!editing ? (
          detail.field_values.length > 0 ? (
            <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2" data-testid="answers-readonly">
              {detail.field_values.map((f) => (
                <div key={f.field_key} className="min-w-0 text-sm">
                  <dt className="text-muted-foreground">{f.label}</dt>
                  <dd className="break-words font-medium" data-testid={`answer-${f.field_key}`}>
                    {display(f.value_text, f.value_file_url)}
                  </dd>
                  {f.updated_at ? (
                    <p className="text-[11px] text-muted-foreground">
                      {t("staffPortal.registrations.answerEditedAt", {
                        date: format(new Date(f.updated_at), "d MMM yyyy HH:mm", { locale: dateLocale }),
                      })}
                    </p>
                  ) : null}
                </div>
              ))}
            </dl>
          ) : (
            <p className="text-sm text-muted-foreground">{t("staffPortal.registrations.answersEmpty")}</p>
          )
        ) : (
          <form
            onSubmit={formik.handleSubmit}
            noValidate
            className="space-y-4 animate-in fade-in slide-in-from-top-1"
            data-testid="answers-edit-form"
          >
            {fields.map((f) => {
              const error = formik.touched[f.field_key] ? (formik.errors[f.field_key] as string | undefined) : undefined;
              return (
                <div key={f.field_key} className="space-y-1.5">
                  {f.field_type !== "checkbox" ? (
                    <Label htmlFor={registrationFieldInputId(f.field_key)} className="text-sm">
                      {f.label}
                      {f.is_required ? <span className="text-destructive"> *</span> : null}
                    </Label>
                  ) : null}
                  <RegistrationFieldInput
                    field={f}
                    value={formik.values[f.field_key] ?? (f.field_type === "checkbox" ? false : "")}
                    disabled={saving}
                    invalid={Boolean(error)}
                    onValueChange={(key, value) => {
                      void formik.setFieldValue(key, value);
                      void formik.setFieldTouched(key, true, false);
                    }}
                    onBlur={(key) => void formik.setFieldTouched(key, true)}
                  />
                  {error ? (
                    <p className="text-xs text-destructive" role="alert" data-testid={`answer-error-${f.field_key}`}>
                      {error}
                    </p>
                  ) : null}
                </div>
              );
            })}

            {reg.status === "confirmed" ? (
              <label className="flex items-start gap-2 rounded-lg border border-border bg-muted/30 p-3 text-sm cursor-pointer">
                <Checkbox
                  checked={notifyAthlete}
                  onCheckedChange={(v) => setNotifyAthlete(v === true)}
                  disabled={saving}
                  data-testid="answers-notify-athlete"
                />
                <span>
                  <span className="font-medium">{t("staffPortal.registrations.answersNotifyAthlete")}</span>
                  <span className="block text-xs text-muted-foreground">
                    {t("staffPortal.registrations.answersNotifyAthleteHint")}
                  </span>
                </span>
              </label>
            ) : null}

            <div className={cn("flex flex-col-reverse gap-2 sm:flex-row sm:justify-end")}>
              <Button type="button" variant="ghost" onClick={cancelEdit} disabled={saving}>
                <X className="mr-1.5 h-4 w-4" />
                {t("common.cancel")}
              </Button>
              <Button type="submit" disabled={saving} data-testid="save-answers">
                {saving ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Save className="mr-1.5 h-4 w-4" />}
                {t("staffPortal.registrations.saveAnswers")}
              </Button>
            </div>
          </form>
        )}
      </div>
    </section>
  );
}
