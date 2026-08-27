import type { MutableRefObject, Ref } from "react";
import type { FormikProps } from "formik";
import { Loader2, Save } from "lucide-react";
import RichHtmlEditor, {
  type RichHtmlEditorHandle,
} from "@/components/blog/RichHtmlEditor";
import GeoCitySelector from "@/components/geo/GeoCitySelector";
import EventAssetUpload from "@/components/staff/EventAssetUpload";
import StaffEventBibModePicker from "@/components/staff/StaffEventBibModePicker";
import StaffFormMissingChips from "@/components/staff/StaffFormMissingChips";
import {
  FieldGroup,
  FieldRow,
  SectionShell,
  ToggleRow,
} from "@/components/staff/event-edit/primitives";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { StaffFormMissingItem } from "@/utils/staffFormMissing";
import type { EventEditFormValues } from "@/utils/buildStaffEventBody";
import type { FeePresentation, SportType } from "@shared/api";
import { cn } from "@/lib/utils";

export type EventEditDetailsTranslate = (
  key: string,
  opts?: Record<string, unknown>,
) => string;

export type CheckInAutoWindowHint = {
  opensAtLocal: string;
  closesAtLocal: string;
} | null;

export interface EventEditDetailsFormProps {
  formik: FormikProps<EventEditFormValues>;
  t: EventEditDetailsTranslate;
  sportTypes: SportType[];
  isAdmin: boolean;
  isNew: boolean;
  endDateBeforeStart: boolean;
  checkInAutoWindowHint: CheckInAutoWindowHint;
  checkInCapHint: string | null;
  citySelectionIncomplete: boolean;
  geoStateId: number | null;
  geoCityId: number | null;
  geoLegacySearchResolved: boolean;
  setGeoStateId: (id: number | null) => void;
  setGeoCityId: (id: number | null) => void;
  setGeoLegacySearchResolved: (resolved: boolean) => void;
  geoUserTouchedRef: MutableRefObject<boolean>;
  effectiveFeePresentation: FeePresentation;
  eventOrganizerStripeReady: boolean;
  onFeePresentationChange: (value: string) => void;
  heroPreviewUrl: string | null;
  bannerPreviewUrl: string | null;
  onHeroSelectFile: (file: File) => void;
  onHeroClear: () => void;
  onBannerSelectFile: (file: File) => void;
  onBannerClear: () => void;
  descriptionEditorRef: Ref<RichHtmlEditorHandle>;
  descriptionHtmlRef: MutableRefObject<string>;
  stageDescriptionImage: (file: File) => string | null;
  eventDetailsMissing: StaffFormMissingItem[];
  savingEvent: boolean;
  uploadingAssets: boolean;
  className?: string;
}

/**
 * Dense Boletópolis-style event details editor (identity → check-in → location → …).
 */
export default function EventEditDetailsForm({
  formik,
  t,
  sportTypes,
  isAdmin,
  isNew,
  endDateBeforeStart,
  checkInAutoWindowHint,
  checkInCapHint,
  citySelectionIncomplete,
  geoStateId,
  geoCityId,
  geoLegacySearchResolved,
  setGeoStateId,
  setGeoCityId,
  setGeoLegacySearchResolved,
  geoUserTouchedRef,
  effectiveFeePresentation,
  eventOrganizerStripeReady,
  onFeePresentationChange,
  heroPreviewUrl,
  bannerPreviewUrl,
  onHeroSelectFile,
  onHeroClear,
  onBannerSelectFile,
  onBannerClear,
  descriptionEditorRef,
  descriptionHtmlRef,
  stageDescriptionImage,
  eventDetailsMissing,
  savingEvent,
  uploadingAssets,
  className,
}: EventEditDetailsFormProps) {
  const showAdminPolicies = !isNew && isAdmin;

  return (
    <SectionShell
      as="form"
      onSubmit={formik.handleSubmit}
      className={cn(className)}
      hint={t("staffPortal.eventEdit.detailsHelp")}
    >
      <div className="rounded-md border border-primary/20 bg-primary/5 px-2.5 py-2 space-y-0.5">
        <p className="text-xs font-medium text-foreground">
          {t("staffPortal.eventEdit.setupGuide.bannerTitle")}
        </p>
        <p className="text-[11px] text-muted-foreground leading-snug">
          {t("staffPortal.eventEdit.setupGuide.bannerBody")}
        </p>
      </div>

      {/* Identity */}
      <FieldGroup
        title={t("staffPortal.eventEdit.setupGuide.steps.details")}
        hint={t("staffPortal.eventEdit.setupGuide.hints.details")}
      >
        <div className="grid sm:grid-cols-2 gap-2">
          <FieldRow
            id="title"
            label={t("staffPortal.eventEdit.fieldTitle")}
            fullWidth
            error={
              formik.touched.title && formik.errors.title
                ? formik.errors.title
                : undefined
            }
          >
            <Input id="title" className="h-9" {...formik.getFieldProps("title")} />
          </FieldRow>

          <FieldRow
            id="sport_type_id"
            label={t("staffPortal.eventEdit.fieldSport")}
            error={
              formik.touched.sport_type_id && formik.errors.sport_type_id
                ? formik.errors.sport_type_id
                : undefined
            }
          >
            <Select
              value={
                formik.values.sport_type_id > 0
                  ? String(formik.values.sport_type_id)
                  : ""
              }
              onValueChange={(v) => formik.setFieldValue("sport_type_id", Number(v))}
            >
              <SelectTrigger id="sport_type_id" className="h-9">
                <SelectValue
                  placeholder={t("staffPortal.eventEdit.fieldSportPlaceholder")}
                />
              </SelectTrigger>
              <SelectContent>
                {sportTypes.map((st) => (
                  <SelectItem key={st.id} value={String(st.id)}>
                    {st.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FieldRow>

          <FieldRow
            id="start_date"
            label={t("staffPortal.eventEdit.fieldStart")}
            error={
              formik.touched.start_date && formik.errors.start_date
                ? formik.errors.start_date
                : undefined
            }
          >
            <Input
              id="start_date"
              type="datetime-local"
              className="h-9"
              {...formik.getFieldProps("start_date")}
            />
          </FieldRow>

          <FieldRow
            id="end_date"
            label={t("staffPortal.eventEdit.fieldEnd")}
            error={
              endDateBeforeStart
                ? t("staffPortal.eventEdit.validation.endBeforeStart")
                : formik.touched.end_date && formik.errors.end_date
                  ? formik.errors.end_date
                  : undefined
            }
            hint={
              !endDateBeforeStart && formik.values.end_date
                ? t("staffPortal.eventEdit.fieldEndHint")
                : undefined
            }
          >
            <Input
              id="end_date"
              type="datetime-local"
              className="h-9"
              {...formik.getFieldProps("end_date")}
            />
          </FieldRow>
        </div>
      </FieldGroup>

      {/* Check-in */}
      <FieldGroup
        title={t("staffPortal.eventEdit.fieldCheckInSection")}
        hint={t("staffPortal.eventEdit.fieldCheckInSectionHint")}
      >
        <div className="grid sm:grid-cols-2 gap-2">
          <FieldRow
            id="check_in_opens_at"
            label={t("staffPortal.eventEdit.fieldCheckInOpens")}
          >
            <Input
              id="check_in_opens_at"
              type="datetime-local"
              className="h-9"
              {...formik.getFieldProps("check_in_opens_at")}
            />
          </FieldRow>
          <FieldRow
            id="check_in_closes_at"
            label={t("staffPortal.eventEdit.fieldCheckInCloses")}
          >
            <Input
              id="check_in_closes_at"
              type="datetime-local"
              className="h-9"
              {...formik.getFieldProps("check_in_closes_at")}
            />
          </FieldRow>
        </div>
        {checkInAutoWindowHint ? (
          <p className="text-[11px] text-muted-foreground leading-snug">
            {t("staffPortal.eventEdit.fieldCheckInAutoHint", {
              opens: checkInAutoWindowHint.opensAtLocal,
              closes: checkInAutoWindowHint.closesAtLocal,
            })}
          </p>
        ) : null}
        {checkInCapHint ? (
          <p className="text-[11px] text-muted-foreground leading-snug">
            {t("staffPortal.eventEdit.fieldCheckInCapHint", {
              closes: checkInCapHint,
            })}
          </p>
        ) : null}
        {(formik.touched.check_in_opens_at || formik.touched.check_in_closes_at) &&
        (formik.errors.check_in_opens_at || formik.errors.check_in_closes_at) ? (
          <p className="text-[11px] text-destructive leading-snug">
            {formik.errors.check_in_opens_at || formik.errors.check_in_closes_at}
          </p>
        ) : null}
      </FieldGroup>

      {/* Location */}
      <FieldGroup
        title={t("staffPortal.eventEdit.locationSection")}
        hint={t("staffPortal.eventEdit.locationSectionHint")}
      >
        <GeoCitySelector
          className="w-full"
          stateId={geoStateId}
          cityId={geoCityId}
          cityName={formik.values.location_city}
          stateName={formik.values.location_state}
          staffRole={isAdmin ? "admin" : "organizer"}
          legacySearchResolved={geoLegacySearchResolved}
          onChange={(sel) => {
            geoUserTouchedRef.current = true;
            setGeoStateId(sel.stateId);
            setGeoCityId(sel.geoCityId);
            setGeoLegacySearchResolved(false);
            void formik.setFieldValue("location_city", sel.city);
            void formik.setFieldValue("location_state", sel.state);
            if (!sel.city) {
              void formik.setFieldValue("location_lat", "");
              void formik.setFieldValue("location_lng", "");
              return;
            }
            if (sel.lat != null) {
              void formik.setFieldValue("location_lat", String(sel.lat));
            }
            if (sel.lng != null) {
              void formik.setFieldValue("location_lng", String(sel.lng));
            }
          }}
        />

        {citySelectionIncomplete ? (
          <p className="text-[11px] text-destructive leading-snug">
            {t("staffPortal.eventEdit.validation.cityFromCatalog")}
          </p>
        ) : null}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          <FieldRow
            id="location_name"
            label={t("staffPortal.eventEdit.fieldVenue")}
            className="sm:col-span-2 lg:col-span-3"
          >
            <Input
              id="location_name"
              className="h-9"
              {...formik.getFieldProps("location_name")}
            />
          </FieldRow>

          <FieldRow id="location_lat" label={t("staffPortal.eventEdit.fieldLat")}>
            <Input
              id="location_lat"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              placeholder="19.4326"
              className="h-9"
              {...formik.getFieldProps("location_lat")}
            />
          </FieldRow>

          <FieldRow
            id="location_lng"
            label={t("staffPortal.eventEdit.fieldLng")}
            className="sm:col-span-2 lg:col-span-2"
            hint={t("staffPortal.eventEdit.fieldLocationHint")}
          >
            <Input
              id="location_lng"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              placeholder="-99.1332"
              className="h-9"
              {...formik.getFieldProps("location_lng")}
            />
          </FieldRow>
        </div>
      </FieldGroup>

      {/* Capacity */}
      <FieldGroup title={t("staffPortal.eventEdit.fieldMaxRegs")}>
        <div className="grid sm:grid-cols-2 gap-2">
          <FieldRow
            id="max_registrations"
            label={t("staffPortal.eventEdit.fieldMaxRegs")}
          >
            <Input
              id="max_registrations"
              type="number"
              min={0}
              className="h-9"
              {...formik.getFieldProps("max_registrations")}
            />
          </FieldRow>

          <FieldRow
            id="max_registrations_per_order"
            label={t("staffPortal.eventEdit.fieldMaxRegsPerOrder")}
            hint={t("staffPortal.eventEdit.fieldMaxRegsPerOrderHint")}
          >
            <Input
              id="max_registrations_per_order"
              type="number"
              min={1}
              max={20}
              className="h-9"
              {...formik.getFieldProps("max_registrations_per_order")}
            />
          </FieldRow>
        </div>
      </FieldGroup>

      {/* Registration window */}
      {!isNew ? (
        <FieldGroup title={t("staffPortal.eventEdit.fieldRegOpens")}>
          <div className="grid sm:grid-cols-2 gap-2">
            <FieldRow
              id="registration_opens_at"
              label={t("staffPortal.eventEdit.fieldRegOpens")}
            >
              <Input
                id="registration_opens_at"
                type="datetime-local"
                className="h-9"
                {...formik.getFieldProps("registration_opens_at")}
              />
            </FieldRow>
            <FieldRow
              id="registration_closes_at"
              label={t("staffPortal.eventEdit.fieldRegCloses")}
            >
              <Input
                id="registration_closes_at"
                type="datetime-local"
                className="h-9"
                {...formik.getFieldProps("registration_closes_at")}
              />
            </FieldRow>
          </div>
        </FieldGroup>
      ) : null}

      {/* Images */}
      <FieldGroup title={t("staffPortal.eventEdit.setupGuide.steps.mediaLocation")}>
        <div className="grid gap-2">
          <FieldRow
            label={t("staffPortal.eventEdit.fieldHero")}
            hint={t("staffPortal.eventEdit.fieldHeroHint")}
          >
            <EventAssetUpload
              kind="image"
              imageRole="hero"
              staffIsAdmin={isAdmin}
              previewUrl={heroPreviewUrl}
              onSelectFile={onHeroSelectFile}
              onClear={onHeroClear}
            />
            <Input
              id="hero_image_url"
              className="h-9 mt-1"
              placeholder={t("staffPortal.eventEdit.fieldHeroUrlFallback")}
              {...formik.getFieldProps("hero_image_url")}
            />
          </FieldRow>

          <FieldRow
            label={t("staffPortal.eventEdit.fieldBanner")}
            hint={t("staffPortal.eventEdit.fieldBannerHint")}
          >
            <EventAssetUpload
              kind="image"
              imageRole="banner"
              staffIsAdmin={isAdmin}
              previewUrl={bannerPreviewUrl}
              onSelectFile={onBannerSelectFile}
              onClear={onBannerClear}
            />
            <Input
              id="banner_image_url"
              className="h-9 mt-1"
              placeholder={t("staffPortal.eventEdit.fieldBannerUrlFallback")}
              {...formik.getFieldProps("banner_image_url")}
            />
          </FieldRow>
        </div>
      </FieldGroup>

      {/* Description */}
      <FieldGroup title={t("staffPortal.eventEdit.fieldDesc")}>
        <div className="grid gap-2">
          <FieldRow
            id="short_description"
            label={t("staffPortal.eventEdit.fieldShortDesc")}
          >
            <Textarea
              id="short_description"
              rows={2}
              className="min-h-[2.5rem]"
              {...formik.getFieldProps("short_description")}
            />
          </FieldRow>

          <FieldRow
            id="description"
            label={t("staffPortal.eventEdit.fieldDesc")}
            hint={t("staffPortal.eventEdit.fieldDescHint")}
          >
            <RichHtmlEditor
              ref={descriptionEditorRef}
              value={formik.values.description}
              onChange={(html) => {
                descriptionHtmlRef.current = html;
                void formik.setFieldValue("description", html);
              }}
              onStageImage={stageDescriptionImage}
              placeholder={t("staffPortal.eventEdit.fieldDescPlaceholder")}
            />
          </FieldRow>
        </div>
      </FieldGroup>

      {/* Policies (admin) */}
      {showAdminPolicies ? (
        <FieldGroup title={t("staffPortal.eventEdit.fieldStatus")}>
          <div className="grid sm:grid-cols-2 gap-2">
            <FieldRow
              id="status"
              label={t("staffPortal.eventEdit.fieldStatus")}
            >
              <Select
                value={formik.values.status}
                onValueChange={(v) => formik.setFieldValue("status", v)}
              >
                <SelectTrigger id="status" className="h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(
                    [
                      ["draft", "staffPortal.events.statusDraft"],
                      ["pending_approval", "staffPortal.events.statusPendingApproval"],
                      ["published", "staffPortal.events.statusPublished"],
                      ["completed", "staffPortal.events.statusCompleted"],
                      ["cancelled", "staffPortal.events.statusCancelled"],
                    ] as const
                  ).map(([value, labelKey]) => (
                    <SelectItem key={value} value={value}>
                      {t(labelKey)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FieldRow>

            <FieldRow
              id="visibility"
              label={t("staffPortal.eventEdit.fieldVisibility")}
            >
              <Select
                value={formik.values.visibility}
                onValueChange={(v) => formik.setFieldValue("visibility", v)}
              >
                <SelectTrigger id="visibility" className="h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(["public", "private", "unlisted"] as const).map((s) => (
                    <SelectItem key={s} value={s}>
                      {t(`staffPortal.eventEdit.visibility.${s}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FieldRow>

            <FieldRow
              id="fee_presentation"
              label={t("staffPortal.eventEdit.fieldFeePresentation")}
              fullWidth
              hint={t("staffPortal.eventEdit.fieldFeePresentationHint")}
            >
              <Select
                value={formik.values.fee_presentation}
                onValueChange={onFeePresentationChange}
              >
                <SelectTrigger id="fee_presentation" className="h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="inherit">
                    {t("staffPortal.eventEdit.feePresentation.inherit")}
                  </SelectItem>
                  <SelectItem value="pass_through">
                    {t("staffPortal.eventEdit.feePresentation.passThrough")}
                  </SelectItem>
                  <SelectItem value="absorb_all">
                    {t("staffPortal.eventEdit.feePresentation.absorbAll")}
                  </SelectItem>
                </SelectContent>
              </Select>
              {formik.values.fee_presentation === "inherit" ? (
                <p className="text-[11px] text-muted-foreground rounded-md border border-border/60 bg-muted/20 px-2.5 py-1.5 mt-1 leading-snug">
                  {t(
                    effectiveFeePresentation === "absorb_all"
                      ? "staffPortal.eventEdit.feePresentationEffectiveAbsorb"
                      : "staffPortal.eventEdit.feePresentationEffectivePassThrough",
                  )}
                </p>
              ) : null}
            </FieldRow>

            <div className="sm:col-span-2 space-y-1.5">
              {eventOrganizerStripeReady ? (
                <ToggleRow
                  label={t("staffPortal.eventEdit.fieldMsiEnabled")}
                  description={t("staffPortal.eventEdit.fieldMsiEnabledHint")}
                  control={
                    <Checkbox
                      checked={formik.values.msi_enabled}
                      onCheckedChange={(v) =>
                        formik.setFieldValue("msi_enabled", v === true)
                      }
                    />
                  }
                />
              ) : null}

              <ToggleRow
                label={t("staffPortal.eventEdit.fieldRequiresWaiver")}
                description={t("staffPortal.eventEdit.fieldRequiresWaiverHint")}
                control={
                  <Checkbox
                    checked={formik.values.requires_waiver}
                    onCheckedChange={(v) =>
                      formik.setFieldValue("requires_waiver", v === true)
                    }
                  />
                }
              />

              <ToggleRow
                label={t("staffPortal.eventEdit.fieldAutoDeactivate")}
                description={t("staffPortal.eventEdit.fieldAutoDeactivateHint")}
                control={
                  <Checkbox
                    checked={formik.values.auto_deactivate_after_event}
                    onCheckedChange={(v) =>
                      formik.setFieldValue("auto_deactivate_after_event", v === true)
                    }
                  />
                }
              />

              <StaffEventBibModePicker
                groupName="event-bib-mode-details"
                value={formik.values.bib_mode}
                onChange={(mode) => formik.setFieldValue("bib_mode", mode)}
                t={t}
              />
            </div>
          </div>
        </FieldGroup>
      ) : null}

      <StaffFormMissingChips
        items={eventDetailsMissing}
        showCompleteState={eventDetailsMissing.length === 0}
      />

      <Button
        type="submit"
        disabled={
          savingEvent ||
          uploadingAssets ||
          sportTypes.length === 0 ||
          formik.values.sport_type_id <= 0
        }
        className="w-full sm:w-auto"
      >
        {savingEvent || uploadingAssets ? (
          <Loader2 className="w-4 h-4 animate-spin mr-2" />
        ) : (
          <Save className="w-4 h-4 mr-2" />
        )}
        {uploadingAssets
          ? t("staffPortal.eventEdit.savingAssets")
          : isNew
            ? t("staffPortal.eventEdit.create")
            : t("staffPortal.eventEdit.save")}
      </Button>
    </SectionShell>
  );
}
