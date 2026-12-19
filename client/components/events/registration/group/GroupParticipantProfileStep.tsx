import type { FeeContext } from "@shared/feePlans";
import { AlertTriangle, ChevronRight, Mail, UserRound } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  isSelectableAthleteGender,
  SELECTABLE_ATHLETE_GENDERS,
  type AthleteUser,
  type EventCategory,
  type FeePresentation,
  type GroupGuestParticipant,
} from "@shared/api";
import {
  isMinorOnReferenceDate,
  isPlausibleEmail,
  normalizeParticipantEmail,
} from "@shared/groupCheckout";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import DatePickerField from "@/components/ui/date-picker-field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import SegmentedChoice from "@/components/ui/segmented-choice";
import WizardBackButton from "@/components/events/registration/WizardBackButton";
import WizardStickyFooter from "@/components/events/registration/WizardStickyFooter";
import GroupCategoryPicker, {
  categoryEligibilityFor,
} from "@/components/events/registration/group/GroupCategoryPicker";
import type { GroupParticipantDraft } from "@/store/slices/groupRegistrationCheckoutSlice";

const EMPTY_GUEST: GroupGuestParticipant = {
  firstName: "",
  lastName: "",
  email: "",
  dateOfBirth: "",
  gender: "",
};

interface GroupParticipantProfileStepProps {
  participant: GroupParticipantDraft;
  user: AthleteUser | null;
  categories: EventCategory[];
  eventStartDate: string;
  /** Event IANA timezone (price-stage dates in the category picker). */
  eventTimeZone?: string | null;
  serviceFeePercent: number;
  feeContext?: FeeContext | null;
  feePresentation: FeePresentation;
  continueLabel: string;
  onChange: (patch: Partial<GroupParticipantDraft>) => void;
  onContinue: () => void;
  /** Hidden for the first participant. */
  onBack?: () => void;
}

/** Identity + category for one participant (you, an account by email, or a guest). */
export default function GroupParticipantProfileStep({
  participant: p,
  user,
  categories,
  eventStartDate,
  eventTimeZone,
  serviceFeePercent,
  feeContext,
  feePresentation,
  continueLabel,
  onChange,
  onContinue,
  onBack,
}: GroupParticipantProfileStepProps) {
  const { t } = useTranslation();
  const id = (field: string) => `group-${p.lineId}-${field}`;
  const guest = p.guest ?? EMPTY_GUEST;
  const setGuest = (patch: Partial<GroupGuestParticipant>) =>
    onChange({ guest: { ...guest, ...patch } });

  const athleteForEligibility =
    p.participantType === "self"
      ? { date_of_birth: user?.dateOfBirth ?? null, gender: user?.gender ?? null }
      : p.participantType === "guest"
        ? { date_of_birth: guest.dateOfBirth || null, gender: guest.gender || null }
        : null;

  const selectedCategory = categories.find((c) => c.id === p.categoryId);
  const eligibility = selectedCategory
    ? categoryEligibilityFor(selectedCategory, athleteForEligibility, eventStartDate)
    : { eligible: true as const };
  const ineligibleReason = "reason" in eligibility ? eligibility.reason : null;

  // Minors are always managed by the buyer; adults when the buyer ticks "I manage this registration".
  const guestIsMinor =
    p.participantType === "guest" &&
    Boolean(guest.dateOfBirth) &&
    isMinorOnReferenceDate(guest.dateOfBirth, eventStartDate);
  const guestManaged = guestIsMinor || Boolean(p.managedByPurchaser);
  const guestEmailInvalid = Boolean(guest.email.trim()) && !isPlausibleEmail(guest.email);
  // The buyer's own email can't identify another runner (their ticket would land on the buyer's
  // account). The server enforces this too; here we warn before they move on.
  const guestEmailIsBuyer =
    p.participantType === "guest" &&
    !guestManaged &&
    Boolean(guest.email.trim()) &&
    Boolean(user?.email) &&
    normalizeParticipantEmail(guest.email) === normalizeParticipantEmail(user?.email ?? "");
  const accountEmailInvalid =
    Boolean(p.accountEmail?.trim()) && !isPlausibleEmail(p.accountEmail ?? "");
  const guestComplete =
    p.participantType !== "guest" ||
    (Boolean(guest.firstName.trim()) &&
      Boolean(guest.lastName.trim()) &&
      (guestManaged ? !guestEmailInvalid : isPlausibleEmail(guest.email)) &&
      !guestEmailIsBuyer &&
      Boolean(guest.dateOfBirth) &&
      isSelectableAthleteGender(guest.gender));
  const accountComplete =
    p.participantType !== "account" || isPlausibleEmail(p.accountEmail ?? "");
  const canContinue = Boolean(p.categoryId) && guestComplete && accountComplete && !ineligibleReason;

  return (
    <div className="space-y-4">
      {p.participantType === "self" ? (
        <div className="flex items-center gap-3 rounded-xl border border-border bg-card/60 px-3 py-2.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary">
            <UserRound className="h-4 w-4" />
          </span>
          <p className="min-w-0 text-sm text-muted-foreground">
            {t("groupRegistration.registeringAsYou", { email: user?.email ?? "" })}
          </p>
        </div>
      ) : (
        <>
          <div className="space-y-1.5">
            <Label id={id("type-label")}>{t("groupRegistration.participantType")}</Label>
            <SegmentedChoice
              aria-labelledby={id("type-label")}
              value={p.participantType}
              options={[
                { value: "guest", label: t("groupRegistration.guestShort") },
                { value: "account", label: t("groupRegistration.hasAccountShort") },
              ]}
              onChange={(type) =>
                onChange({ participantType: type, accountEmail: undefined, guest: undefined })
              }
            />
            <p className="text-xs text-muted-foreground">
              {p.participantType === "guest"
                ? t("groupRegistration.guestHint")
                : t("groupRegistration.accountHint")}
            </p>
          </div>

          {p.participantType === "account" ? (
            <div className="space-y-1.5">
              <Label htmlFor={id("account-email")}>{t("common.email")}</Label>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id={id("account-email")}
                  type="email"
                  autoComplete="off"
                  className="h-11 pl-9"
                  value={p.accountEmail ?? ""}
                  onChange={(e) => onChange({ accountEmail: e.target.value })}
                  aria-invalid={accountEmailInvalid || undefined}
                  aria-describedby={accountEmailInvalid ? id("account-email-error") : undefined}
                />
              </div>
              {accountEmailInvalid ? (
                <p id={id("account-email-error")} className="text-xs text-destructive">
                  {t("common.invalidEmail")}
                </p>
              ) : null}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor={id("first-name")}>{t("groupRegistration.firstName")}</Label>
                  <Input
                    id={id("first-name")}
                    autoComplete="off"
                    className="h-11"
                    value={guest.firstName}
                    onChange={(e) => setGuest({ firstName: e.target.value })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={id("last-name")}>{t("groupRegistration.lastName")}</Label>
                  <Input
                    id={id("last-name")}
                    autoComplete="off"
                    className="h-11"
                    value={guest.lastName}
                    onChange={(e) => setGuest({ lastName: e.target.value })}
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={id("email")}>
                  {guestManaged ? t("groupRegistration.guestEmailOptional") : t("groupRegistration.guestEmail")}
                </Label>
                <Input
                  id={id("email")}
                  type="email"
                  autoComplete="off"
                  className="h-11"
                  value={guest.email}
                  onChange={(e) => setGuest({ email: e.target.value })}
                  aria-invalid={guestEmailInvalid || guestEmailIsBuyer || undefined}
                  aria-describedby={
                    guestEmailInvalid
                      ? id("email-error")
                      : guestEmailIsBuyer
                        ? id("email-is-buyer")
                        : id("email-hint")
                  }
                />
                {guestEmailInvalid ? (
                  <p id={id("email-error")} className="text-xs text-destructive">
                    {t("common.invalidEmail")}
                  </p>
                ) : guestEmailIsBuyer ? (
                  <p
                    id={id("email-is-buyer")}
                    role="alert"
                    className="flex items-start gap-1.5 text-xs text-destructive"
                  >
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>{t("groupRegistration.guestEmailIsYours")}</span>
                  </p>
                ) : (
                  <p id={id("email-hint")} className="text-xs text-muted-foreground">
                    {guestManaged
                      ? t("groupRegistration.guestEmailManagedHint")
                      : t("groupRegistration.guestEmailOwnHint")}
                  </p>
                )}
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor={id("dob")}>{t("groupRegistration.dateOfBirth")}</Label>
                  <DatePickerField
                    id={id("dob")}
                    value={guest.dateOfBirth}
                    onChange={(v) => setGuest({ dateOfBirth: v })}
                    variant="birthDate"
                    showIcon
                  />
                </div>
                <div className="space-y-1.5">
                  <Label id={id("gender-label")}>{t("groupRegistration.gender")}</Label>
                  <SegmentedChoice
                    aria-labelledby={id("gender-label")}
                    value={guest.gender}
                    options={SELECTABLE_ATHLETE_GENDERS.map((g) => ({
                      value: g,
                      label: t(`athletePortal.profile.gender.${g}`),
                    }))}
                    onChange={(gender) => setGuest({ gender })}
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={id("guardian")}>{t("groupRegistration.guardianRelationship")}</Label>
                <Input
                  id={id("guardian")}
                  className="h-11"
                  value={p.guardianRelationship ?? ""}
                  onChange={(e) => onChange({ guardianRelationship: e.target.value })}
                  placeholder={t("groupRegistration.guardianPlaceholder")}
                />
              </div>
              <div className="flex items-start gap-3 rounded-xl border border-border bg-card/60 p-3">
                <Checkbox
                  id={id("managed")}
                  checked={guestManaged}
                  disabled={guestIsMinor}
                  onCheckedChange={(v) => onChange({ managedByPurchaser: v === true })}
                  className="mt-0.5"
                />
                <Label htmlFor={id("managed")} className="cursor-pointer leading-snug">
                  <span className="font-medium text-foreground">
                    {t("groupRegistration.managedByPurchaser")}
                  </span>
                  <span className="mt-0.5 block text-xs font-normal text-muted-foreground">
                    {guestIsMinor
                      ? t("groupRegistration.managedMinorHint")
                      : t("groupRegistration.managedByPurchaserHint")}
                  </span>
                </Label>
              </div>
            </div>
          )}
        </>
      )}

      <div className="space-y-1.5">
        <Label htmlFor={id("category")}>{t("groupRegistration.category")}</Label>
        <GroupCategoryPicker
          id={id("category")}
          categories={categories}
          value={p.categoryId}
          onChange={(categoryId) => onChange({ categoryId, fieldValues: {} })}
          athlete={athleteForEligibility}
          eventStartDate={eventStartDate}
          eventTimeZone={eventTimeZone}
          serviceFeePercent={serviceFeePercent}
          feeContext={feeContext}
          feePresentation={feePresentation}
          invalid={Boolean(ineligibleReason)}
        />
        {ineligibleReason ? (
          <p className="text-xs text-destructive">
            {ineligibleReason === "age"
              ? t("groupRegistration.selectedIneligibleAge")
              : t("groupRegistration.selectedIneligibleGender")}
          </p>
        ) : null}
      </div>

      <WizardStickyFooter>
        {onBack ? <WizardBackButton onClick={onBack} /> : null}
        <Button
          type="button"
          className="flex-1 btn-primary"
          disabled={!canContinue}
          onClick={onContinue}
        >
          {continueLabel}
          <ChevronRight className="ml-1 h-4 w-4" />
        </Button>
      </WizardStickyFooter>
    </div>
  );
}
