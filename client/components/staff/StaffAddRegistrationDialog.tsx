import { useEffect, useState } from "react";
import { useFormik } from "formik";
import * as Yup from "yup";
import { Loader2, UserPlus } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import DatePickerField from "@/components/ui/date-picker-field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import SegmentedChoice from "@/components/ui/segmented-choice";
import { formatPriceMxn } from "@/utils/eventFormat";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { createStaffRegistration, fetchStaffEventDetail } from "@/store/slices/staffPortalSlice";
import {
  normalizeApiDateOnly,
  SELECTABLE_ATHLETE_GENDERS,
  type SelectableAthleteGender,
  type StaffEventCategory,
  type StaffEventRow,
  type StaffRole,
} from "@shared/api";
import { canOrganizerEditEvents, canOrganizerRecordManualSale } from "@/utils/staffNav";
import { isMinorOnReferenceDate } from "@shared/groupCheckout";


interface StaffAddRegistrationDialogProps {
  /** Fixed event — omit when using `events` picker mode */
  eventId?: number;
  role: StaffRole;
  /** Pre-loaded categories when `eventId` is set */
  categories?: StaffEventCategory[];
  /** Event list for picker mode (global registrations, all-events filter) */
  events?: StaffEventRow[];
  /** Folio = bib events assign the bib from the folio — no manual bib input. */
  bibMode?: string | null;
  onCreated?: () => void;
}

export default function StaffAddRegistrationDialog({
  eventId: fixedEventId,
  role,
  categories = [],
  events,
  bibMode,
  onCreated,
}: StaffAddRegistrationDialogProps) {
  const { t, i18n } = useTranslation();
  const dispatch = useAppDispatch();
  const {
    creatingStaffRegistration,
    createStaffRegistrationError,
    eventDetail,
    loadingEventDetail,
  } = useAppSelector((s) => s.staffPortal);
  const { user } = useAppSelector((s) => s.staffAuth);
  const [open, setOpen] = useState(false);
  const [pickedEventId, setPickedEventId] = useState("");

  const organizerRole = user?.type === "organizer" ? user.role : undefined;
  const canEdit =
    role === "admin" || canOrganizerEditEvents(organizerRole ?? "");
  const manualSaleOnly =
    !canEdit && canOrganizerRecordManualSale(organizerRole ?? "");

  const resolvedEventId =
    fixedEventId ?? (pickedEventId ? Number(pickedEventId) : undefined);
  const resolvedCategories =
    fixedEventId != null ? categories : (eventDetail?.categories ?? []);

  useEffect(() => {
    if (!open || fixedEventId != null || !pickedEventId) return;
    dispatch(fetchStaffEventDetail({ eventId: Number(pickedEventId), role }));
  }, [open, fixedEventId, pickedEventId, dispatch, role]);

  useEffect(() => {
    if (!open) {
      setPickedEventId("");
    }
  }, [open]);

  const eventStartDate =
    eventDetail?.event && (resolvedEventId == null || Number(eventDetail.event.id) === resolvedEventId)
      ? normalizeApiDateOnly(eventDetail.event.start_date)
      : null;
  const guestIsMinorOn = (dob: string) =>
    Boolean(dob && eventStartDate) && isMinorOnReferenceDate(dob, eventStartDate ?? "");

  const formik = useFormik({
    initialValues: {
      athlete_email: "",
      event_category_id: "",
      comp: !manualSaleOnly,
      manual_sale: manualSaleOnly,
      create_guest: false,
      guest_first_name: "",
      guest_last_name: "",
      guest_date_of_birth: "",
      guest_gender: "" as SelectableAthleteGender | "",
      managed_by_purchaser: false,
      purchaser_email: "",
      waiver_waived: false,
      bib_number: "",
    },
    validationSchema: Yup.object({
      // Runners managed by the buyer (minor or ticked) don't need an email of their own.
      athlete_email: Yup.string()
        .email(t("common.invalidEmail"))
        .test("required-unless-managed", t("common.required"), function (value) {
          const v = this.parent as { create_guest: boolean; managed_by_purchaser: boolean; guest_date_of_birth: string };
          if (value?.trim()) return true;
          return v.create_guest && (v.managed_by_purchaser || guestIsMinorOn(v.guest_date_of_birth));
        }),
      event_category_id: Yup.string().required(t("common.required")),
      // New guests need M/F like every registration (categories, awards, shirt cuts).
      guest_gender: Yup.string().when("create_guest", {
        is: true,
        then: (s) => s.oneOf([...SELECTABLE_ATHLETE_GENDERS], t("common.required")).required(t("common.required")),
      }),
    }),
    enableReinitialize: true,
    onSubmit: async (values, { resetForm }) => {
      if (!resolvedEventId) return;
      const result = await dispatch(
        createStaffRegistration({
          eventId: resolvedEventId,
          role,
          body: {
            athlete_email: values.athlete_email.trim() || undefined,
            event_category_id: Number(values.event_category_id),
            comp: values.manual_sale || manualSaleOnly ? false : values.comp,
            manual_sale: values.manual_sale || manualSaleOnly || undefined,
            create_guest: values.create_guest || undefined,
            guest_first_name: values.create_guest ? values.guest_first_name.trim() : undefined,
            guest_last_name: values.create_guest ? values.guest_last_name.trim() : undefined,
            guest_date_of_birth: values.create_guest ? values.guest_date_of_birth : undefined,
            guest_gender: values.create_guest ? values.guest_gender || undefined : undefined,
            managed_by_purchaser: values.managed_by_purchaser || undefined,
            purchaser_email: values.create_guest && values.purchaser_email.trim() ? values.purchaser_email.trim() : undefined,
            waiver_waived: values.waiver_waived,
            bib_number: values.bib_number.trim() || undefined,
          },
        }),
      );
      if (createStaffRegistration.fulfilled.match(result)) {
        resetForm();
        setOpen(false);
        onCreated?.();
      }
    },
  });

  const guestIsMinor = formik.values.create_guest && guestIsMinorOn(formik.values.guest_date_of_birth);
  const guestManaged = formik.values.create_guest && (formik.values.managed_by_purchaser || guestIsMinor);
  // Buyer's own email can't identify another runner (server enforces; warn here first).
  const runnerEmailIsBuyer =
    formik.values.create_guest &&
    !guestManaged &&
    Boolean(formik.values.athlete_email.trim()) &&
    formik.values.athlete_email.trim().toLowerCase() ===
      formik.values.purchaser_email.trim().toLowerCase();
  const activeCategories = resolvedCategories.filter((c) => c.is_active);
  const canSubmit =
    resolvedEventId != null &&
    activeCategories.length > 0 &&
    !creatingStaffRegistration &&
    !runnerEmailIsBuyer &&
    (!eventDetail?.event?.requires_waiver ||
      eventDetail.event.requires_waiver === 0 ||
      formik.values.waiver_waived);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" className="shrink-0">
          <UserPlus className="w-4 h-4 mr-2" />
          {t("staffPortal.registrations.addManual")}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t("staffPortal.registrations.addManualTitle")}</DialogTitle>
          <DialogDescription>{t("staffPortal.registrations.addManualSubtitle")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={formik.handleSubmit} className="space-y-4 mt-2">
          {events && fixedEventId == null ? (
            <div className="space-y-2">
              <Label htmlFor="pick-event">{t("staffPortal.registrations.selectEvent")}</Label>
              <Select
                value={pickedEventId}
                onValueChange={(v) => {
                  setPickedEventId(v);
                  formik.setFieldValue("event_category_id", "");
                }}
              >
                <SelectTrigger id="pick-event">
                  <SelectValue placeholder={t("staffPortal.registrations.selectEvent")} />
                </SelectTrigger>
                <SelectContent>
                  {events.map((ev) => (
                    <SelectItem key={ev.id} value={String(ev.id)}>
                      {ev.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}
          <div className="space-y-2">
            <Label htmlFor="athlete_email">
              {guestManaged
                ? t("staffPortal.registrations.runnerEmailOptional")
                : t("staffPortal.team.fieldEmail")}
            </Label>
            <Input
              id="athlete_email"
              type="email"
              aria-invalid={
                Boolean(formik.touched.athlete_email && formik.errors.athlete_email) ||
                runnerEmailIsBuyer ||
                undefined
              }
              {...formik.getFieldProps("athlete_email")}
            />
            {formik.touched.athlete_email && formik.errors.athlete_email ? (
              <p className="text-xs text-destructive">{formik.errors.athlete_email}</p>
            ) : runnerEmailIsBuyer ? (
              <p role="alert" className="text-xs text-destructive">
                {t("staffPortal.registrations.runnerEmailIsBuyer")}
              </p>
            ) : formik.values.create_guest ? (
              <p className="text-xs text-muted-foreground">
                {guestManaged
                  ? t("staffPortal.registrations.runnerEmailManagedHint")
                  : t("staffPortal.registrations.runnerEmailOwnHint")}
              </p>
            ) : null}
          </div>
          <div className="flex items-center gap-2 text-sm">
            <Checkbox
              id="manual-create-guest"
              checked={formik.values.create_guest}
              onCheckedChange={(v) => formik.setFieldValue("create_guest", Boolean(v))}
            />
            <Label htmlFor="manual-create-guest" className="font-normal">
              {t("staffPortal.registrations.createGuest")}
            </Label>
          </div>
          {formik.values.create_guest ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="manual-guest-first">{t("staffPortal.registrations.guestFirstName")}</Label>
                <Input id="manual-guest-first" {...formik.getFieldProps("guest_first_name")} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="manual-guest-last">{t("staffPortal.registrations.guestLastName")}</Label>
                <Input id="manual-guest-last" {...formik.getFieldProps("guest_last_name")} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="manual-guest-dob">{t("staffPortal.registrations.guestDob")}</Label>
                <DatePickerField
                  id="manual-guest-dob"
                  variant="birthDate"
                  value={formik.values.guest_date_of_birth}
                  onChange={(v) => formik.setFieldValue("guest_date_of_birth", v)}
                  onBlur={() => formik.setFieldTouched("guest_date_of_birth", true)}
                  showIcon={false}
                  triggerClassName="rounded-md bg-background"
                />
              </div>
              <div className="space-y-2">
                <Label id="manual-guest-gender-label">{t("groupRegistration.gender")}</Label>
                <SegmentedChoice
                  aria-labelledby="manual-guest-gender-label"
                  value={formik.values.guest_gender}
                  options={SELECTABLE_ATHLETE_GENDERS.map((g) => ({
                    value: g,
                    label: t(`athletePortal.profile.gender.${g}`),
                  }))}
                  onChange={(g) => void formik.setFieldValue("guest_gender", g)}
                  invalid={Boolean(formik.submitCount > 0 && formik.errors.guest_gender)}
                />
              </div>
              <div className="flex items-start gap-2 text-sm sm:col-span-2">
                <Checkbox
                  id="manual-guest-managed"
                  checked={guestManaged}
                  disabled={guestIsMinor}
                  onCheckedChange={(v) => formik.setFieldValue("managed_by_purchaser", Boolean(v))}
                  className="mt-0.5"
                />
                <Label htmlFor="manual-guest-managed" className="font-normal leading-snug">
                  {t("staffPortal.registrations.managedByPurchaser")}
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    {guestIsMinor
                      ? t("staffPortal.registrations.managedMinorHint")
                      : t("staffPortal.registrations.managedByPurchaserHint")}
                  </span>
                </Label>
              </div>
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="manual-purchaser-email">{t("staffPortal.registrations.purchaserEmail")}</Label>
                <Input id="manual-purchaser-email" type="email" {...formik.getFieldProps("purchaser_email")} />
                <p className="text-xs text-muted-foreground">{t("staffPortal.registrations.purchaserEmailHint")}</p>
              </div>
            </div>
          ) : null}
          <div className="space-y-2">
            <Label htmlFor="category">{t("staffPortal.people.colCategory")}</Label>
            {loadingEventDetail && fixedEventId == null && pickedEventId ? (
              <div className="flex items-center gap-2 text-sm text-muted-foreground py-2">
                <Loader2 className="w-4 h-4 animate-spin" />
                {t("common.loading")}
              </div>
            ) : (
              <Select
                value={formik.values.event_category_id}
                onValueChange={(v) => formik.setFieldValue("event_category_id", v)}
                disabled={!resolvedEventId || activeCategories.length === 0}
              >
                <SelectTrigger id="category">
                  <SelectValue placeholder={t("staffPortal.registrations.selectCategory")} />
                </SelectTrigger>
                <SelectContent>
                  {activeCategories.map((c) => (
                    <SelectItem key={c.id} value={String(c.id)}>
                      {c.name} — {formatPriceMxn(c.price_cents, i18n.language)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
          {bibMode === "separate" || (bibMode == null && eventDetail?.event?.bib_mode === "separate") ? (
            <div className="space-y-2">
              <Label htmlFor="bib">{t("staffPortal.registrations.bibOptional")}</Label>
              <Input id="bib" {...formik.getFieldProps("bib_number")} />
            </div>
          ) : null}
          {/* Comp and manual sale are exclusive — one choice, not two checkboxes. */}
          {manualSaleOnly ? (
            <p className="text-sm text-muted-foreground">{t("staffPortal.registrations.modePaid")}</p>
          ) : (
            <div className="space-y-2">
              <Label id="manual-mode-label">{t("staffPortal.registrations.modeLabel")}</Label>
              <SegmentedChoice
                aria-labelledby="manual-mode-label"
                value={formik.values.manual_sale ? "manual_sale" : "comp"}
                options={[
                  { value: "comp", label: t("staffPortal.registrations.modeComp") },
                  { value: "manual_sale", label: t("staffPortal.registrations.modePaid") },
                ]}
                onChange={(mode) => {
                  void formik.setFieldValue("comp", mode === "comp");
                  void formik.setFieldValue("manual_sale", mode === "manual_sale");
                }}
              />
            </div>
          )}
          {eventDetail?.event?.requires_waiver !== false &&
          eventDetail?.event?.requires_waiver !== 0 ? (
            <div className="flex items-start gap-2 text-sm">
              <Checkbox
                id="manual-waiver-waived"
                checked={formik.values.waiver_waived}
                onCheckedChange={(v) => formik.setFieldValue("waiver_waived", Boolean(v))}
                className="mt-0.5"
              />
              <Label htmlFor="manual-waiver-waived" className="font-normal leading-snug text-muted-foreground">
                {t("staffPortal.registrations.waiverWaivedManual")}
              </Label>
            </div>
          ) : null}
          {createStaffRegistrationError ? (
            <p className="text-sm text-destructive">{createStaffRegistrationError}</p>
          ) : null}
          <Button type="submit" disabled={!canSubmit} className="w-full">
            {creatingStaffRegistration ? (
              <Loader2 className="w-4 h-4 animate-spin mr-2" />
            ) : (
              <UserPlus className="w-4 h-4 mr-2" />
            )}
            {t("staffPortal.registrations.addManualSubmit")}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
