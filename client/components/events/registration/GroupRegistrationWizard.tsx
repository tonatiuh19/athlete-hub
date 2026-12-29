import { buildClientFeeContext } from "@/utils/clientFeeContext";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { registrationEventPath } from "@/utils/registrationSessionStorage";
import { ChevronRight, Users } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import WizardAuthStep from "@/components/events/registration/WizardAuthStep";
import { WizardFooterSlotContext } from "@/components/events/registration/WizardStickyFooter";
import WizardBackButton from "@/components/events/registration/WizardBackButton";
import WizardStickyFooter from "@/components/events/registration/WizardStickyFooter";
import WizardProgress from "@/components/events/registration/WizardProgress";
import GroupParticipantProfileStep from "@/components/events/registration/group/GroupParticipantProfileStep";
import GroupOrderReview from "@/components/events/registration/group/GroupOrderReview";
import QuantityStepper from "@/components/ui/quantity-stepper";
import { previewGroupOrder } from "@/utils/groupOrderPreview";
import { formatPriceMxn } from "@/utils/eventFormat";
import WizardWaiverStep from "@/components/events/registration/WizardWaiverStep";
import WizardExtrasStep from "@/components/events/registration/WizardExtrasStep";
import WizardRegistrationFieldsForm from "@/components/events/registration/WizardRegistrationFieldsForm";
import WizardGroupCheckoutStep from "@/components/events/registration/WizardGroupCheckoutStep";
import WizardGroupResultStep from "@/components/events/registration/WizardGroupResultStep";
import {
  REGISTRATION_WIZARD_BODY_CLASS,
  REGISTRATION_WIZARD_FOOTER_SLOT_CLASS,
  REGISTRATION_WIZARD_DIALOG_CONTENT_CLASS,
  REGISTRATION_WIZARD_HEADER_CLASS,
  REGISTRATION_WIZARD_TITLE_CLASS,
} from "@/utils/registrationWizardDialog";
import { useAppDispatch, useAppSelector, useAppStore } from "@/store/hooks";
import {
  closeGroupRegistrationWizard,
  createGroupRegistrationCheckout,
  initGroupParticipants,
  openGroupRegistrationWizard,
  setCurrentParticipantIndex,
  setGroupIncludeSelf,
  setGroupParticipantCount,
  setGroupWizardStep,
  setGroupWaiverForCurrent,
  updateCurrentParticipant,
  type GroupParticipantDraft,
  selectGroupAppliedDiscountCode,
  acceptGroupStageChange,
  applyGroupStageChange,
  groupStageClosedWithoutReplacement,
} from "@/store/slices/groupRegistrationCheckoutSlice";
import { useStageCloseTimer } from "@/hooks/useStageCloseTimer";
import { extrasForCategory, stageChangeRow } from "@/utils/stageChange";
import StageChangeNotice from "@/components/events/registration/StageChangeNotice";
import { fetchPaymentConfig } from "@/store/slices/registrationCheckoutSlice";
import { fetchEventDetail, refreshEventDetail } from "@/store/slices/marketplaceSlice";
import { fetchAthleteRegistrations } from "@/store/slices/athletePortalSlice";
import {
  eventRequiresWaiver,
  getApplicableRegistrationWaivers,
  isWaiverMisconfigured,
} from "@/utils/eventRegistrationWaivers";
import { filterRegistrationFieldsForCategory } from "@shared/registrationFields";
import type { GroupCheckoutLineItemInput } from "@shared/api";
import { cn } from "@/lib/utils";
import { isCategoryPaidCheckoutBlocked } from "@/utils/eventPaymentAvailability";
import { athleteNeedsEventProfileCompletion } from "@/utils/athleteProfileCompletion";
import { useEnsureAthleteProfile } from "@/hooks/useEnsureAthleteProfile";
import GroupDistanceConfirm from "@/components/events/registration/group/GroupDistanceConfirm";
import { distinctDistanceCount } from "@shared/priceTiers";

export { openGroupRegistrationWizard };

type ParticipantSubStep = "profile" | "fields" | "waiver" | "extras";

/** "Tú" only for yourself; others fall back to "Persona N" until named. */
function participantDisplayName(
  p: GroupParticipantDraft,
  index: number,
  t: (key: string, opts?: Record<string, unknown>) => string,
): string {
  if (p.participantType === "self") return t("groupRegistration.you");
  const fallback = t("groupRegistration.personN", { n: index + 1 });
  if (p.participantType === "account") return p.accountEmail?.trim() || fallback;
  return `${p.guest?.firstName ?? ""} ${p.guest?.lastName ?? ""}`.trim() || fallback;
}

function participantDateOfBirth(
  p: GroupParticipantDraft | undefined,
  selfDob: string | null | undefined,
): string | null | undefined {
  if (!p) return null;
  if (p.participantType === "self") return selfDob;
  if (p.participantType === "guest") return p.guest?.dateOfBirth || null;
  return null;
}

function nextAfter(
  current: ParticipantSubStep,
  available: ParticipantSubStep[],
): ParticipantSubStep | null {
  const idx = available.indexOf(current);
  if (idx < 0 || idx >= available.length - 1) return null;
  return available[idx + 1];
}

function prevBefore(
  current: ParticipantSubStep,
  available: ParticipantSubStep[],
): ParticipantSubStep | null {
  const idx = available.indexOf(current);
  if (idx <= 0) return null;
  return available[idx - 1];
}

export default function GroupRegistrationWizard() {
  const { t, i18n } = useTranslation();
  const dispatch = useAppDispatch();
  const store = useAppStore();
  const { eventDetail } = useAppSelector((s) => s.marketplace);
  const { token, user } = useAppSelector((s) => s.athleteAuth);
  const {
    open,
    step,
    eventSlug,
    simulationToken,
    participantCount,
    includeSelf,
    currentParticipantIndex,
    participants,
    checkout,
    confirmResult,
    discountPreview,
    loadingCheckout,
    paymentFailed,
    failureMessage,
    error,
    errorLineId,
    paymentBusy,
    stageClosed,
    stageChange,
  } = useAppSelector((s) => s.groupRegistration);
  const appliedDiscountCode = useAppSelector(selectGroupAppliedDiscountCode);
  const athleteProfileReady = useEnsureAthleteProfile(open);

  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());
  const [subStep, setSubStep] = useState<ParticipantSubStep>("profile");

  const categories = useMemo(() => {
    const all = eventDetail?.categories ?? [];
    const paymentsOk = eventDetail?.payments_available ?? true;
    return all.filter((c) => !isCategoryPaidCheckoutBlocked(c, paymentsOk));
  }, [eventDetail?.categories, eventDetail?.payments_available]);
  const current = participants[currentParticipantIndex];
  const currentCategory = categories.find((c) => c.id === current?.categoryId);
  const currentParticipantDob = participantDateOfBirth(current, user?.dateOfBirth);
  const registrationWaivers = useMemo(
    () =>
      getApplicableRegistrationWaivers(eventDetail, {
        categoryId: current?.categoryId ?? 0,
        dateOfBirth: currentParticipantDob,
        eventStartDate: eventDetail?.event.start_date,
      }),
    [eventDetail, current?.categoryId, currentParticipantDob],
  );
  /** No waivers apply for this participant despite event requiring one (bad targeting). */
  const participantWaiverEmpty =
    eventRequiresWaiver(eventDetail) &&
    Boolean(currentParticipantDob) &&
    Boolean(current?.categoryId) &&
    registrationWaivers.length === 0;
  const needsWaiver =
    eventRequiresWaiver(eventDetail) &&
    (registrationWaivers.length > 0 || participantWaiverEmpty);
  const waiverMisconfigured = isWaiverMisconfigured(eventDetail);

  const registrationFields = useMemo(() => {
    const all = eventDetail?.registrationFields ?? [];
    if (!currentCategory?.id) return [];
    return filterRegistrationFieldsForCategory(all, currentCategory.id);
  }, [eventDetail?.registrationFields, currentCategory?.id]);

  const registrationExtras = useMemo(() => {
    const all = eventDetail?.extras ?? [];
    if (!currentCategory?.id) return all;
    return all.filter((extra) => {
      const scope = extra.scope_type ?? "all_categories";
      if (scope === "all_categories") return true;
      return (extra.category_ids ?? []).includes(currentCategory.id);
    });
  }, [eventDetail?.extras, currentCategory?.id]);

  const groupFeeContext = useMemo(() => buildClientFeeContext(eventDetail), [eventDetail]);

  const orderPreview = useMemo(
    () =>
      previewGroupOrder({
        participants,
        categories,
        eventExtras: eventDetail?.extras ?? [],
        serviceFeePercent: eventDetail?.serviceFeePercent ?? 0,
        feePresentation: eventDetail?.feePresentation ?? "pass_through",
        discount: discountPreview,
        feeContext: groupFeeContext,
      }),
    [participants, categories, eventDetail?.extras, eventDetail?.serviceFeePercent, eventDetail?.feePresentation, discountPreview, groupFeeContext],
  );

  const hasFields = registrationFields.length > 0;
  const hasExtras = registrationExtras.length > 0;
  const maxPerOrder = eventDetail?.event?.max_registrations_per_order ?? 10;
  const buyerRegistered = eventDetail?.myRegistration?.status === "confirmed";

  const availableSubSteps = useMemo((): ParticipantSubStep[] => {
    const steps: ParticipantSubStep[] = ["profile"];
    if (hasFields) steps.push("fields");
    if (needsWaiver) steps.push("waiver");
    if (hasExtras) steps.push("extras");
    return steps;
  }, [hasFields, needsWaiver, hasExtras]);

  const groupSteps = useMemo(
    () => [
      { key: "auth", label: t("groupRegistration.stepAccount") },
      { key: "quantity", label: t("groupRegistration.stepPeople") },
      { key: "participant", label: t("groupRegistration.stepParticipants") },
      { key: "review", label: t("groupRegistration.stepReview") },
      { key: "checkout", label: t("groupRegistration.stepPayment") },
    ],
    [t],
  );
  const groupStepIndex = Math.max(
    0,
    groupSteps.findIndex((s) => s.key === step),
  );

  const currentParticipantLabel = current
    ? participantDisplayName(current, currentParticipantIndex, t)
    : "";

  useEffect(() => {
    if (open && eventSlug) {
      if (!simulationToken) {
        if (!eventDetail?.event || eventDetail.event.slug !== eventSlug) {
          dispatch(fetchEventDetail(eventSlug));
        }
      }
      dispatch(fetchPaymentConfig({ simulationToken }));
    }
  }, [
    open,
    eventSlug,
    simulationToken,
    eventDetail?.event,
    eventDetail?.event?.slug,
    dispatch,
  ]);

  useEffect(() => {
    if (!open) setSubStep("profile");
  }, [open, currentParticipantIndex]);

  const wizardBodyRef = useRef<HTMLDivElement>(null);
  const [footerSlot, setFooterSlot] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return;
    wizardBodyRef.current?.scrollTo({ top: 0, behavior: "auto" });
  }, [open, step, subStep, currentParticipantIndex]);

  useEffect(() => {
    if (!open || !token || step !== "auth") return;
    // The buyer's own line needs DOB/gender for eligibility; wait for the profile.
    if (!athleteProfileReady) return;
    // Auth step shows the profile completion form (DOB + male/female) first.
    if (athleteNeedsEventProfileCompletion(user)) return;
    if (buyerRegistered) dispatch(setGroupIncludeSelf(false));
    dispatch(setGroupWizardStep("quantity"));
  }, [open, token, step, buyerRegistered, dispatch, user, athleteProfileReady]);

  useEffect(() => {
    if (!open || !confirmResult?.success) return;
    dispatch(fetchAthleteRegistrations());
  }, [open, confirmResult?.success, dispatch]);

  // A paid checkout ID is spent: the next group this buyer starts (without reloading) gets a new
  // one. Unpaid attempts keep theirs so reopening resumes the same pending payment.
  useEffect(() => {
    if (confirmResult?.success) setIdempotencyKey(crypto.randomUUID());
  }, [confirmResult?.success]);

  /** If a step disappears (e.g. category loses scoped fields), snap back to a valid step. */
  useEffect(() => {
    if (step !== "participant") return;
    if (!availableSubSteps.includes(subStep)) {
      setSubStep(availableSubSteps[0] ?? "profile");
    }
  }, [step, subStep, availableSubSteps]);

  const lineItemsForCheckout = useMemo((): GroupCheckoutLineItemInput[] => {
    return participants
      .filter((p) => p.categoryId > 0)
      .map((p) => ({
        lineId: p.lineId,
        participantType: p.participantType,
        accountEmail: p.accountEmail,
        guest: p.guest,
        guardianRelationship: p.guardianRelationship,
        managedByPurchaser: p.managedByPurchaser,
        categoryId: p.categoryId,
        fieldValues: p.fieldValues ?? {},
        waiverSignatures: p.waiverSignatures,
        selectedExtras: p.selectedExtras,
        extraFieldAnswers: p.extraFieldAnswers,
        waitlistEntryId: p.waitlistEntryId,
      }));
  }, [participants]);

  const advanceParticipant = () => {
    setSubStep("profile");
    if (currentParticipantIndex < participants.length - 1) {
      dispatch(setCurrentParticipantIndex(currentParticipantIndex + 1));
    } else {
      dispatch(setGroupWizardStep("review"));
    }
  };

  const goNextParticipantSubStep = () => {
    const nxt = nextAfter(subStep, availableSubSteps);
    if (nxt) {
      setSubStep(nxt);
      return;
    }
    advanceParticipant();
  };

  const goPrevParticipantSubStep = () => {
    const prev = prevBefore(subStep, availableSubSteps);
    if (prev) {
      setSubStep(prev);
      return;
    }
    if (currentParticipantIndex > 0) {
      setSubStep("profile");
      dispatch(setCurrentParticipantIndex(currentParticipantIndex - 1));
    }
  };

  const profileContinueLabel = (() => {
    const nxt = nextAfter("profile", availableSubSteps);
    if (nxt === "fields") return t("groupRegistration.continueToFields");
    if (nxt === "waiver") return t("groupRegistration.continueToWaiver");
    if (nxt === "extras") return t("groupRegistration.continueToExtras");
    return currentParticipantIndex < participants.length - 1
      ? t("groupRegistration.nextParticipant")
      : t("groupRegistration.reviewOrder");
  })();

  const fieldsContinueLabel = (() => {
    const nxt = nextAfter("fields", availableSubSteps);
    if (nxt === "waiver") return t("groupRegistration.continueToWaiver");
    if (nxt === "extras") return t("groupRegistration.continueToExtras");
    return currentParticipantIndex < participants.length - 1
      ? t("groupRegistration.nextParticipant")
      : t("groupRegistration.reviewOrder");
  })();

  // Multi-distance events: the buyer must confirm every participant's distance before paying.
  // Any change of a participant's category clears the confirmation.
  const needsDistanceConfirm = distinctDistanceCount(categories) >= 2;
  const distanceSignature = participants.map((p) => `${p.lineId}:${p.categoryId}`).join("|");
  const [distancesConfirmed, setDistancesConfirmed] = useState(false);
  useEffect(() => {
    setDistancesConfirmed(false);
  }, [distanceSignature]);
  const distanceBlocked =
    (needsDistanceConfirm && !distancesConfirmed) || Boolean(stageChange && !stageChange.accepted);

  useStageCloseTimer({
    enabled: open && step !== "result" && !paymentBusy && !stageClosed && !loadingCheckout,
    scope: "group",
    categoryIds: participants.map((p) => p.categoryId).filter((id) => id > 0),
    categories: eventDetail?.event.slug === eventSlug ? eventDetail?.categories : undefined,
  });

  // A stage in this order closed: load the current prices and move those runners to them.
  useEffect(() => {
    if (!open || !stageClosed || !eventSlug) return;
    let cancelled = false;
    void (async () => {
      if (!simulationToken) await dispatch(refreshEventDetail(eventSlug));
      if (cancelled) return;
      const detail = store.getState().marketplace.eventDetail ?? eventDetail;
      const byId = (id: number | null | undefined) =>
        id ? detail?.categories.find((c) => c.id === id) : undefined;
      setIdempotencyKey(crypto.randomUUID());
      const closedIds = Object.keys(stageClosed).map(Number);
      if (closedIds.some((id) => !byId(stageClosed[id]))) {
        dispatch(groupStageClosedWithoutReplacement(t("registrationWizard.stageChange.none")));
        return;
      }
      const rows: ReturnType<typeof stageChangeRow>[] = [];
      let unsignedIndex = -1;
      const moved = participants.map((p, i) => {
        const to = byId(stageClosed[p.categoryId]);
        const from = byId(p.categoryId);
        if (!to || !from) return p;
        const row = stageChangeRow(p.lineId, from, to);
        rows.push({ ...row, distance: `${participantDisplayName(p, i, t)} · ${row.distance}` });
        const waivers = getApplicableRegistrationWaivers(detail, {
          categoryId: to.id,
          dateOfBirth: participantDateOfBirth(p, user?.dateOfBirth),
          eventStartDate: detail?.event.start_date,
        });
        const signed = (p.waiverSignatures ?? []).filter((s) => waivers.some((w) => w.id === s.waiverId));
        const complete = waivers.every((w) => signed.some((s) => s.waiverId === w.id));
        // Only once the buyer reached the review: before that they still pass by the waiver step.
        if (!complete && unsignedIndex < 0 && (step === "review" || step === "checkout")) unsignedIndex = i;
        return {
          ...p,
          categoryId: to.id,
          category: to,
          waiverSignatures: signed.length ? signed : undefined,
          selectedExtras: extrasForCategory(p.selectedExtras, detail, to.id),
          extraFieldAnswers: extrasForCategory(p.extraFieldAnswers, detail, to.id),
        };
      });
      dispatch(applyGroupStageChange({ rows, participants: moved, unsignedIndex }));
      if (unsignedIndex >= 0) setSubStep("waiver");
    })();
    return () => {
      cancelled = true;
    };
    // Runs once per closed stage; everything else is read at that moment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, stageClosed]);

  const errorLineIndex = errorLineId
    ? participants.findIndex((p) => p.lineId === errorLineId)
    : -1;

  const handleStartCheckout = () => {
    if (!eventSlug || distanceBlocked) return;
    dispatch(
      createGroupRegistrationCheckout({
        slug: eventSlug,
        lineItems: lineItemsForCheckout,
        idempotencyKey,
        discountCode: appliedDiscountCode,
        simulationToken: simulationToken || undefined,
      }),
    );
  };

  const handleRetry = () => {
    setIdempotencyKey(crypto.randomUUID());
    dispatch(setGroupWizardStep("review"));
  };

  if (!open || !eventSlug) return null;

  if (!eventDetail || eventDetail.event.slug !== eventSlug) {
    return (
      <Dialog open={open} onOpenChange={(v) => !v && dispatch(closeGroupRegistrationWizard())}>
        <DialogContent className="max-w-sm bg-background border-border">
          <div className="py-8 text-center text-muted-foreground text-sm">
            {t("common.loading")}
          </div>
        </DialogContent>
      </Dialog>
    );
  }

  const subStepLabels: Record<ParticipantSubStep, string> = {
    profile: t("groupRegistration.subStepProfile"),
    fields: t("groupRegistration.subStepFields"),
    waiver: t("groupRegistration.subStepWaiver"),
    extras: t("groupRegistration.subStepExtras"),
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => !v && dispatch(closeGroupRegistrationWizard())}
    >
      <DialogContent className={REGISTRATION_WIZARD_DIALOG_CONTENT_CLASS}>
        <DialogHeader className={REGISTRATION_WIZARD_HEADER_CLASS}>
          <div className={`${REGISTRATION_WIZARD_TITLE_CLASS} flex items-start justify-between gap-2`}>
            <div className="min-w-0 flex-1">
              <DialogTitle className="flex items-center gap-2 text-base">
                <Users className="w-5 h-5 text-primary shrink-0" />
                <span className="min-w-0 truncate">{t("groupRegistration.title")}</span>
              </DialogTitle>
              {step === "participant" && (
                <p className="text-xs text-muted-foreground min-w-0 truncate">
                  {t("groupRegistration.participantProgress", {
                    current: currentParticipantIndex + 1,
                    total: participants.length,
                  })}
                  {currentParticipantLabel ? ` · ${currentParticipantLabel}` : ""}
                </p>
              )}
            </div>
          </div>
          {step !== "result" && !waiverMisconfigured ? (
            <WizardProgress
              steps={groupSteps}
              currentIndex={groupStepIndex}
              stepOfLabel={t("registrationWizard.steps.stepOf", {
                current: groupStepIndex + 1,
                total: groupSteps.length,
              })}
              nextStepHint={
                groupStepIndex < groupSteps.length - 1
                  ? t("registrationWizard.steps.nextStep", {
                      label: groupSteps[groupStepIndex + 1]?.label ?? "",
                    })
                  : null
              }
              variant="compact"
            />
          ) : null}
        </DialogHeader>

        <WizardFooterSlotContext.Provider value={footerSlot}>
        <div ref={wizardBodyRef} className={REGISTRATION_WIZARD_BODY_CLASS}>
          {waiverMisconfigured && step !== "result" ? (
            <div className="py-6 text-center space-y-3">
              <p className="text-sm text-destructive">{t("eventDetail.waiverNotConfigured")}</p>
              <p className="text-xs text-muted-foreground">
                {t("eventDetail.waiverNotConfiguredHint")}
              </p>
            </div>
          ) : null}

          {!waiverMisconfigured && step === "auth" && (
            <WizardAuthStep
              returnTo={
                eventSlug ? registrationEventPath({ eventSlug, simulationToken }) : undefined
              }
              onAuthed={() => {
                if (buyerRegistered) dispatch(setGroupIncludeSelf(false));
                dispatch(setGroupWizardStep("quantity"));
              }}
            />
          )}

          {!waiverMisconfigured && step === "quantity" && (
            <div className="space-y-5">
              <div className="space-y-2">
                <Label htmlFor="group-count" className="text-base font-semibold">
                  {t("groupRegistration.howMany")}
                </Label>
                <QuantityStepper
                  id="group-count"
                  value={participantCount}
                  min={1}
                  max={maxPerOrder}
                  onChange={(n) => dispatch(setGroupParticipantCount(n))}
                  decreaseLabel={t("groupRegistration.fewerPeople")}
                  increaseLabel={t("groupRegistration.morePeople")}
                  unitLabel={t("groupRegistration.peopleUnit", { count: participantCount })}
                />
                <p className="text-xs text-muted-foreground">
                  {t("groupRegistration.maxPerOrder", { max: maxPerOrder })}
                </p>
              </div>
              {!buyerRegistered && (
                <div className="flex items-center gap-3 rounded-xl border border-border bg-card/60 p-3">
                  <Checkbox
                    id="group-include-me"
                    checked={includeSelf}
                    onCheckedChange={(v) => dispatch(setGroupIncludeSelf(v === true))}
                  />
                  <Label htmlFor="group-include-me" className="cursor-pointer">
                    {t("groupRegistration.includeMe")}
                  </Label>
                </div>
              )}
              {error && <p className="text-sm text-destructive">{error}</p>}
              <WizardStickyFooter>
                <Button
                  className="flex-1 btn-primary"
                  onClick={() => {
                    dispatch(initGroupParticipants());
                    dispatch(setGroupWizardStep("participant"));
                  }}
                >
                  {t("groupRegistration.continue")}
                  <ChevronRight className="w-4 h-4 ml-1" />
                </Button>
              </WizardStickyFooter>
            </div>
          )}

          {!waiverMisconfigured && step === "participant" && current && (
            <div className="space-y-4">
              {availableSubSteps.length > 1 ? (
                <nav
                  aria-label={t("groupRegistration.participantSteps")}
                  className="flex flex-wrap gap-1.5"
                >
                  {availableSubSteps.map((s) => {
                    const active = s === subStep;
                    const reached =
                      availableSubSteps.indexOf(s) <= availableSubSteps.indexOf(subStep);
                    return (
                      <button
                        key={s}
                        type="button"
                        disabled={!reached}
                        onClick={() => reached && setSubStep(s)}
                        className={cn(
                          "rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors",
                          active
                            ? "border-primary/40 bg-primary/15 text-foreground"
                            : reached
                              ? "border-border bg-card text-muted-foreground hover:border-primary/30"
                              : "border-border/50 bg-muted/30 text-muted-foreground/50 cursor-not-allowed",
                        )}
                      >
                        {subStepLabels[s]}
                      </button>
                    );
                  })}
                </nav>
              ) : null}

              {subStep === "profile" && eventDetail ? (
                <GroupParticipantProfileStep
                  key={current.lineId}
                  participant={current}
                  user={user}
                  categories={categories}
                  eventStartDate={String(eventDetail.event.start_date)}
                  eventTimeZone={eventDetail.event.timezone}
                  serviceFeePercent={eventDetail.serviceFeePercent}
                  feeContext={groupFeeContext}
                  feePresentation={eventDetail.feePresentation ?? "pass_through"}
                  continueLabel={profileContinueLabel}
                  onChange={(patch) => dispatch(updateCurrentParticipant(patch))}
                  onContinue={goNextParticipantSubStep}
                  onBack={currentParticipantIndex > 0 ? goPrevParticipantSubStep : undefined}
                />
              ) : null}

              {subStep === "fields" && hasFields ? (
                <WizardRegistrationFieldsForm
                  fields={registrationFields}
                  initialValues={current.fieldValues}
                  participantLabel={t("groupRegistration.fieldsForPerson", {
                    name: currentParticipantLabel,
                  })}
                  submitLabel={fieldsContinueLabel}
                  onBack={goPrevParticipantSubStep}
                  onSubmit={(fieldValues) => {
                    dispatch(updateCurrentParticipant({ fieldValues }));
                    goNextParticipantSubStep();
                  }}
                />
              ) : null}

              {subStep === "waiver" && participantWaiverEmpty ? (
                <div className="py-6 text-center space-y-3 min-w-0">
                  <p className="text-sm text-destructive">{t("eventDetail.waiverNotConfigured")}</p>
                  <p className="text-xs text-muted-foreground">
                    {t("eventDetail.waiverNotConfiguredHint")}
                  </p>
                  <WizardBackButton
                    onClick={goPrevParticipantSubStep}
                    className="w-full sm:w-auto"
                  />
                </div>
              ) : null}

              {subStep === "waiver" && registrationWaivers.length > 0 ? (
                <WizardWaiverStep
                  key={current.lineId}
                  waivers={registrationWaivers}
                  acceptedSignatures={current.waiverSignatures}
                  onBack={goPrevParticipantSubStep}
                  onAccepted={(signatures) => {
                    dispatch(setGroupWaiverForCurrent(signatures));
                    goNextParticipantSubStep();
                  }}
                />
              ) : null}

              {subStep === "extras" && currentCategory && (
                <WizardExtrasStep
                  extras={registrationExtras}
                  feeContext={groupFeeContext}
                  serviceFeePercent={eventDetail.serviceFeePercent}
                  feePresentation={eventDetail.feePresentation ?? "pass_through"}
                  initialSelection={Object.fromEntries(
                    (current.selectedExtras ?? []).map((row) => [
                      row.extraId,
                      row.quantity,
                    ]),
                  )}
                  profilePrefill={
                    user
                      ? {
                          shirt_size: user.shirtSize ?? null,
                          city: user.city ?? null,
                        }
                      : undefined
                  }
                  onBack={goPrevParticipantSubStep}
                  onComplete={({ selectedExtras, extraFieldAnswers }) => {
                    dispatch(
                      updateCurrentParticipant({
                        selectedExtras,
                        extraFieldAnswers,
                      }),
                    );
                    goNextParticipantSubStep();
                  }}
                />
              )}
            </div>
          )}

          {!waiverMisconfigured && step === "review" && eventDetail && eventSlug && (
            <div className="space-y-4">
              {stageChange ? (
                <StageChangeNotice
                  change={stageChange}
                  onAccept={() => {
                    dispatch(acceptGroupStageChange());
                    setDistancesConfirmed(true);
                  }}
                />
              ) : null}

              <GroupOrderReview
                slug={eventSlug}
                participants={participants}
                categories={categories}
                feePresentation={eventDetail.feePresentation ?? "pass_through"}
                preview={orderPreview}
                participantLabel={(p, i) => participantDisplayName(p, i, t)}
                onEditParticipant={(i) => {
                  setSubStep("profile");
                  dispatch(setCurrentParticipantIndex(i));
                  dispatch(setGroupWizardStep("participant"));
                }}
              />
              {needsDistanceConfirm ? (
                <GroupDistanceConfirm
                  confirmed={distancesConfirmed}
                  onConfirmedChange={setDistancesConfirmed}
                  disabled={loadingCheckout}
                />
              ) : null}
              {error && errorLineIndex >= 0 ? (
                <div
                  role="alert"
                  className="space-y-2 rounded-xl border border-destructive/40 bg-destructive/5 p-3"
                >
                  <p className="text-sm text-destructive">{error}</p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setSubStep("profile");
                      dispatch(setCurrentParticipantIndex(errorLineIndex));
                      dispatch(setGroupWizardStep("participant"));
                    }}
                  >
                    {t("groupRegistration.errors.fixParticipant", {
                      name: participantDisplayName(participants[errorLineIndex], errorLineIndex, t),
                    })}
                  </Button>
                </div>
              ) : error ? (
                <p className="text-sm text-destructive">{error}</p>
              ) : null}
              <WizardStickyFooter>
                <WizardBackButton
                  onClick={() => {
                    setSubStep("profile");
                    dispatch(setCurrentParticipantIndex(Math.max(0, participants.length - 1)));
                    dispatch(setGroupWizardStep("participant"));
                  }}
                />
                <Button
                  className="flex-1 btn-primary"
                  disabled={loadingCheckout || distanceBlocked}
                  onClick={handleStartCheckout}
                >
                  {loadingCheckout
                    ? t("groupRegistration.preparingCheckout")
                    : orderPreview.totalCents <= 0
                      ? t("common.continue")
                      : t("groupRegistration.continueToPaymentTotal", {
                        total: formatPriceMxn(orderPreview.totalCents, i18n.language),
                      })}
                </Button>
              </WizardStickyFooter>
            </div>
          )}

          {!waiverMisconfigured && step === "checkout" && checkout && (
            <WizardGroupCheckoutStep
              slug={eventSlug}
              eventTitle={eventDetail.event.title}
            />
          )}

          {step === "result" && (
            <WizardGroupResultStep
              success={!paymentFailed && Boolean(confirmResult?.success)}
              showInvite={!simulationToken}
              failureMessage={failureMessage}
              confirmationEmail={confirmResult?.confirmationEmail ?? user?.email ?? null}
              eventTitle={eventDetail.event.title}
              eventSlug={eventSlug}
              order={confirmResult?.order}
              onRetry={handleRetry}
              onClose={() => dispatch(closeGroupRegistrationWizard())}
            />
          )}
        </div>
          <div ref={setFooterSlot} className={REGISTRATION_WIZARD_FOOTER_SLOT_CLASS} />
        </WizardFooterSlotContext.Provider>
      </DialogContent>
    </Dialog>
  );
}
