import { buildClientFeeContext } from "@/utils/clientFeeContext";
import { useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useTranslation } from "react-i18next";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import WizardAuthStep from "@/components/events/registration/WizardAuthStep";
import { WizardFooterSlotContext } from "@/components/events/registration/WizardStickyFooter";
import WizardCheckoutStep from "@/components/events/registration/WizardCheckoutStep";
import WizardExtrasStep from "@/components/events/registration/WizardExtrasStep";
import WizardResultStep from "@/components/events/registration/WizardResultStep";
import WizardWaiverStep from "@/components/events/registration/WizardWaiverStep";
import {
  usePersistRegistrationSession,
  useRestoreRegistrationSession,
} from "@/components/events/registration/RegistrationPaymentReturnHandler";
import { useAppDispatch, useAppSelector, useAppStore } from "@/store/hooks";
import { useStageCloseTimer } from "@/hooks/useStageCloseTimer";
import { extrasForCategory } from "@/utils/stageChange";
import {
  applyStageChange,
  stageClosedWithoutReplacement,
  fetchPaymentConfig,
  joinEventWaitlist,
  resetCheckoutSession,
  resumeRegistrationCheckout,
  setWaiverAcceptance,
  setWizardStep,
  syncWizardCategory,
} from "@/store/slices/registrationCheckoutSlice";
import { dismissRegistrationWizard } from "@/utils/dismissRegistrationWizard";
import { athleteNeedsEventProfileCompletion } from "@/utils/athleteProfileCompletion";
import { useEnsureAthleteProfile } from "@/hooks/useEnsureAthleteProfile";
import {
  clearRegistrationSession,
  loadRegistrationSession,
  registrationEventPath,
} from "@/utils/registrationSessionStorage";
import { fetchEventDetail, refreshEventDetail } from "@/store/slices/marketplaceSlice";
import {
  fetchAthleteRegistrations,
  fetchAthleteWaitlist,
} from "@/store/slices/athletePortalSlice";
import WizardProgress from "@/components/events/registration/WizardProgress";
import {
  REGISTRATION_WIZARD_BODY_CLASS,
  REGISTRATION_WIZARD_FOOTER_SLOT_CLASS,
  REGISTRATION_WIZARD_DIALOG_CONTENT_CLASS,
  REGISTRATION_WIZARD_HEADER_CLASS,
  REGISTRATION_WIZARD_TITLE_CLASS,
} from "@/utils/registrationWizardDialog";
import {
  eventRequiresWaiver,
  getApplicableRegistrationWaivers,
  isWaiverMisconfigured,
} from "@/utils/eventRegistrationWaivers";
import {
  prerequisiteGapToWizardStep,
  resolveFirstIncompleteRegistrationStep,
  type RegistrationPrerequisiteGap,
} from "@/utils/registrationWizardPrerequisites";

export default function EventRegistrationWizard() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const store = useAppStore();
  const { eventDetail } = useAppSelector((s) => s.marketplace);
  const {
    open,
    step,
    eventSlug,
    simulationToken,
    category,
    paymentFailed,
    failureMessage,
    failureKind,
    confirmResult,
    waitlistJoined,
    waitlistMode,
    waitlistClaimMode,
    joiningWaitlist,
    waiverAcceptance,
    checkout,
    loadingCheckout,
    discountCode,
    selectedExtras,
    extraFieldAnswers,
    paymentBusy,
    stageClosed,
  } = useAppSelector((s) => s.registrationCheckout);
  const { token, user: athleteUser } = useAppSelector((s) => s.athleteAuth);
  const athleteProfileReady = useEnsureAthleteProfile(open);

  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => crypto.randomUUID());
  const [restoredFieldValues, setRestoredFieldValues] = useState<
    Record<string, string | boolean> | null
  >(null);
  const [checkoutPaymentReady, setCheckoutPaymentReady] = useState(false);
  /** Last known registration details — survives payment failure / retry. */
  const lastFieldValuesRef = useRef<Record<string, string | boolean> | null>(null);
  const [resumeHint, setResumeHint] = useState<RegistrationPrerequisiteGap | null>(null);
  const wizardBodyRef = useRef<HTMLDivElement>(null);
  const [footerSlot, setFooterSlot] = useState<HTMLDivElement | null>(null);

  const registrationWaivers = useMemo(
    () =>
      getApplicableRegistrationWaivers(eventDetail, {
        categoryId: category?.id ?? 0,
        dateOfBirth: athleteUser?.dateOfBirth,
        eventStartDate: eventDetail?.event.start_date,
      }),
    [eventDetail, category?.id, athleteUser?.dateOfBirth],
  );

  const registrationExtras = useMemo(() => {
    const all = eventDetail?.extras ?? [];
    if (!category?.id) return all;
    return all.filter((extra) => {
      const scope = extra.scope_type ?? "all_categories";
      if (scope === "all_categories") return true;
      return (extra.category_ids ?? []).includes(category.id);
    });
  }, [eventDetail?.extras, category?.id]);

  const registrationFields = useMemo(() => {
    const all = eventDetail?.registrationFields ?? [];
    if (!category?.id) return all;
    return all.filter((field) => {
      const scope = field.scope_type ?? "all_categories";
      if (scope === "all_categories") return true;
      return (field.category_ids ?? []).includes(category.id);
    });
  }, [eventDetail?.registrationFields, category?.id]);

  const needsWaiver = eventRequiresWaiver(eventDetail) && registrationWaivers.length > 0;
  const waiverMisconfigured =
    isWaiverMisconfigured(eventDetail) ||
    (eventRequiresWaiver(eventDetail) &&
      Boolean(athleteUser?.dateOfBirth) &&
      Boolean(category?.id) &&
      registrationWaivers.length === 0);
  const hasExtras = registrationExtras.length > 0;
  const stepAfterWaiver: "extras" | "checkout" = hasExtras ? "extras" : "checkout";
  const stepAfterAuth = needsWaiver ? "waiver" : stepAfterWaiver;
  // Back targets; auth is never a target because it auto-advances once signed in.
  const stepBeforeExtras: "waiver" | null = needsWaiver ? "waiver" : null;
  const stepBeforeCheckout: "extras" | "waiver" | null = hasExtras
    ? "extras"
    : stepBeforeExtras;

  const resumeAttempted = useRef(false);

  useEffect(() => {
    if (!open) {
      resumeAttempted.current = false;
      setCheckoutPaymentReady(false);
      lastFieldValuesRef.current = null;
      setResumeHint(null);
    }
  }, [open]);

  useRestoreRegistrationSession({
    open,
    eventSlug,
    categoryId: category?.id ?? null,
    onRestoreIdempotencyKey: setIdempotencyKey,
    onRestoreWaiver: (signatures) => dispatch(setWaiverAcceptance(signatures)),
    onRestoreStep: (s) => dispatch(setWizardStep(s)),
    onRestoreSession: (saved) => {
      if (saved.fieldValues) {
        setRestoredFieldValues(saved.fieldValues);
        lastFieldValuesRef.current = saved.fieldValues;
      }
      if (saved.checkoutPaymentReady) setCheckoutPaymentReady(true);
    },
  });

  useEffect(() => {
    if (!open || !eventSlug || !token || category?.id == null || resumeAttempted.current) return;
    // Resume restores a session left by a reload/redirect — decide once, when the wizard opens.
    // Re-checking later would pick up this very flow's own persisted session and race confirm.
    resumeAttempted.current = true;
    const saved = loadRegistrationSession(eventSlug, category.id);
    if (!saved || saved.step !== "checkout") return;
    if (!saved.paymentPublicUuid && !saved.idempotencyKey) return;
    void dispatch(
      resumeRegistrationCheckout({
        slug: eventSlug,
        paymentPublicUuid: saved.paymentPublicUuid,
        idempotencyKey: saved.idempotencyKey,
        simulationToken: simulationToken || saved.simulationToken,
      }),
    ).then((result) => {
      if (!resumeRegistrationCheckout.fulfilled.match(result)) return;
      if (result.payload.status === "complete") {
        clearRegistrationSession();
        return;
      }
      if (
        result.payload.status === "checkout" &&
        result.payload.checkout?.fieldValues
      ) {
        setRestoredFieldValues(result.payload.checkout.fieldValues);
        lastFieldValuesRef.current = result.payload.checkout.fieldValues;
      }
    });
  }, [open, eventSlug, token, category?.id, dispatch, simulationToken]);

  const persistedFieldValues =
    checkout?.fieldValues ?? restoredFieldValues ?? lastFieldValuesRef.current ?? undefined;

  usePersistRegistrationSession({
    open,
    eventSlug,
    categoryId: category?.id ?? null,
    idempotencyKey,
    step,
    paymentPublicUuid: checkout?.paymentPublicUuid,
    waiverAcceptance,
    discountCode,
    simulationToken: simulationToken || undefined,
    fieldValues: persistedFieldValues,
    checkoutPaymentReady: checkoutPaymentReady || Boolean(checkout),
  });

  const stepsMeta = useMemo(
    () =>
      waitlistMode
        ? ([
            { key: "auth", label: t("registrationWizard.steps.auth") },
            { key: "result", label: t("registrationWizard.steps.result") },
          ] as Array<{ key: string; label: string }>)
        : ([
            { key: "auth", label: t("registrationWizard.steps.auth") },
            needsWaiver
              ? { key: "waiver", label: t("registrationWizard.steps.waiver") }
              : null,
            hasExtras
              ? { key: "extras", label: t("registrationWizard.steps.extras") }
              : null,
            { key: "checkout", label: t("registrationWizard.steps.checkout") },
            { key: "result", label: t("registrationWizard.steps.result") },
          ].filter(Boolean) as Array<{ key: string; label: string }>),
    [t, needsWaiver, hasExtras, waitlistMode],
  );

  const progressSteps = stepsMeta.filter((s) => s.key !== "result");

  /** Expand checkout into Datos → Pago so athletes always know the sub-phase. */
  const displaySteps = useMemo(() => {
    return progressSteps.flatMap((s) => {
      if (s.key !== "checkout") return [s];
      return [
        { key: "checkout-details", label: t("registrationWizard.steps.checkoutDetails") },
        { key: "checkout-payment", label: t("registrationWizard.steps.checkoutPayment") },
      ];
    });
  }, [progressSteps, t]);

  const displayStepIndex = useMemo(() => {
    if (step === "checkout") {
      const paymentIdx = displaySteps.findIndex((s) => s.key === "checkout-payment");
      const detailsIdx = displaySteps.findIndex((s) => s.key === "checkout-details");
      if (checkoutPaymentReady || Boolean(checkout)) {
        return Math.max(paymentIdx, 0);
      }
      return Math.max(detailsIdx, 0);
    }
    const idx = displaySteps.findIndex((s) => s.key === step);
    return Math.max(idx, 0);
  }, [step, displaySteps, checkoutPaymentReady, checkout]);

  const stepOfLabel = t("registrationWizard.steps.stepOf", {
    current: displayStepIndex + 1,
    total: Math.max(displaySteps.length, 1),
  });

  const nextStepHint =
    step !== "result" && displayStepIndex < displaySteps.length - 1
      ? t("registrationWizard.steps.nextStep", {
          label: displaySteps[displayStepIndex + 1]?.label ?? "",
        })
      : null;

  useEffect(() => {
    if (!open || !eventSlug) return;
    if (simulationToken) return;
    if (!eventDetail || eventDetail.event.slug !== eventSlug) {
      dispatch(fetchEventDetail(eventSlug));
    }
  }, [open, eventSlug, simulationToken, eventDetail, dispatch]);

  // A resume before the event hydrated opens with a stub category (no name/price).
  useEffect(() => {
    if (!open || !category || eventDetail?.event.slug !== eventSlug) return;
    const hydrated = eventDetail.categories.find((c) => c.id === category.id);
    if (
      hydrated &&
      (hydrated.name !== category.name || hydrated.price_cents !== category.price_cents)
    ) {
      dispatch(syncWizardCategory(hydrated));
    }
  }, [open, category, eventDetail, eventSlug, dispatch]);

  useStageCloseTimer({
    enabled:
      open && step !== "result" && !waitlistMode && !paymentBusy && !stageClosed && !loadingCheckout,
    scope: "single",
    categoryIds: category ? [category.id] : [],
    categories: eventDetail?.event.slug === eventSlug ? eventDetail?.categories : undefined,
  });

  // The stage being paid closed: load the current prices and move this checkout to them.
  useEffect(() => {
    if (!open || !stageClosed || !category || !eventSlug) return;
    let cancelled = false;
    void (async () => {
      const toId = stageClosed[category.id];
      if (!simulationToken) await dispatch(refreshEventDetail(eventSlug));
      if (cancelled) return;
      const detail = store.getState().marketplace.eventDetail ?? eventDetail;
      const to = toId ? detail?.categories.find((c) => c.id === toId) : undefined;
      // Commit these before the store changes: the store update renders first, and the new stage's
      // step would open on "payment" and create its checkout with the old stage's ID.
      flushSync(() => {
        setCheckoutPaymentReady(false);
        setIdempotencyKey(crypto.randomUUID());
      });
      if (!to) {
        dispatch(stageClosedWithoutReplacement(t("registrationWizard.stageChange.none")));
        return;
      }
      const from = detail?.categories.find((c) => c.id === category.id) ?? category;
      const waivers = getApplicableRegistrationWaivers(detail, {
        categoryId: to.id,
        dateOfBirth: athleteUser?.dateOfBirth,
        eventStartDate: detail?.event.start_date,
      });
      const kept = (waiverAcceptance ?? []).filter((s) => waivers.some((w) => w.id === s.waiverId));
      const signed = !eventRequiresWaiver(detail) || waivers.every((w) => kept.some((s) => s.waiverId === w.id));
      dispatch(
        applyStageChange({
          from,
          to,
          waiverAcceptance: kept.length ? kept : null,
          selectedExtras: extrasForCategory(selectedExtras, detail, to.id),
          extraFieldAnswers: extrasForCategory(extraFieldAnswers, detail, to.id),
          // Earlier steps stay where they are; from checkout, only go back for a missing waiver.
          step: step === "auth" || step === "waiver" || step === "extras" ? step : signed ? "checkout" : "waiver",
        }),
      );
    })();
    return () => {
      cancelled = true;
    };
    // Runs once per closed stage; everything else is read at that moment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, stageClosed]);

  useEffect(() => {
    if (open) dispatch(fetchPaymentConfig({ simulationToken }));
  }, [open, dispatch, simulationToken]);

  useEffect(() => {
    if (!open || !token || step !== "auth") return;
    if (waitlistMode) return;
    if (!eventDetail || eventDetail.event.slug !== eventSlug) return;
    // Waivers and eligibility depend on the profile; never advance before it loads.
    if (!athleteProfileReady) return;
    // Auth step shows the profile completion form (DOB + male/female) first.
    if (athleteNeedsEventProfileCompletion(athleteUser)) return;
    dispatch(setWizardStep(stepAfterAuth));
  }, [
    open,
    token,
    step,
    waitlistMode,
    dispatch,
    eventDetail,
    eventSlug,
    stepAfterAuth,
    athleteUser,
    athleteProfileReady,
  ]);

  useEffect(() => {
    if (!open || !waitlistMode || !token || !eventSlug || !category) return;
    if (step !== "auth" || joiningWaitlist || waitlistJoined) return;
    dispatch(joinEventWaitlist({ slug: eventSlug, categoryId: category.id }));
  }, [
    open,
    waitlistMode,
    token,
    step,
    eventSlug,
    category,
    joiningWaitlist,
    waitlistJoined,
    dispatch,
  ]);

  useEffect(() => {
    if (!open || !confirmResult?.success) return;
    clearRegistrationSession();
    if (waitlistClaimMode) {
      dispatch(fetchAthleteWaitlist());
      dispatch(fetchAthleteRegistrations());
    }
  }, [open, confirmResult, waitlistClaimMode, dispatch]);

  useEffect(() => {
    if (!open) return;
    const el = wizardBodyRef.current;
    if (!el) return;
    el.scrollTo({ top: 0, behavior: step === "result" ? "smooth" : "auto" });
    // checkoutPaymentReady: "Tus datos" → "Pago" stays on step "checkout".
  }, [open, step, checkoutPaymentReady, confirmResult?.success, paymentFailed]);

  if (!open || !category || !eventSlug) return null;

  if (!eventDetail || eventDetail.event.slug !== eventSlug) {
    return (
      <Dialog open={open} onOpenChange={(v) => !v && dismissRegistrationWizard(dispatch)}>
        <DialogContent className="max-w-sm bg-background border-border">
          <div className="py-8 text-center text-muted-foreground text-sm">{t("common.loading")}</div>
        </DialogContent>
      </Dialog>
    );
  }

  const handleClose = () => dismissRegistrationWizard(dispatch);
  const handleViewRegistrations = () => dismissRegistrationWizard(dispatch);

  const restoreSessionArtifacts = () => {
    if (!eventSlug || category?.id == null) return;
    const saved = loadRegistrationSession(eventSlug, category.id);
    if (saved?.fieldValues) {
      setRestoredFieldValues(saved.fieldValues);
      lastFieldValuesRef.current = saved.fieldValues;
    }
    if (saved?.waiverAcceptance?.length) {
      dispatch(setWaiverAcceptance(saved.waiverAcceptance));
    }
  };

  const resumeToFirstIncomplete = (
    preferredGap?: RegistrationPrerequisiteGap,
  ): RegistrationPrerequisiteGap => {
    restoreSessionArtifacts();
    const fieldValues =
      lastFieldValuesRef.current ??
      restoredFieldValues ??
      (eventSlug && category?.id != null
        ? loadRegistrationSession(eventSlug, category.id)?.fieldValues
        : null) ??
      null;

    const gap =
      preferredGap ??
      resolveFirstIncompleteRegistrationStep({
        isAuthenticated: Boolean(token),
        needsWaiver,
        waiverAcceptance:
          waiverAcceptance ??
          (eventSlug && category?.id != null
            ? loadRegistrationSession(eventSlug, category.id)?.waiverAcceptance
            : null),
        hasExtras,
        registrationFields,
        fieldValues,
      });

    dispatch(resetCheckoutSession());
    setIdempotencyKey(crypto.randomUUID());
    setCheckoutPaymentReady(false);

    if (fieldValues) {
      setRestoredFieldValues(fieldValues);
      lastFieldValuesRef.current = fieldValues;
    }

    dispatch(setWizardStep(prerequisiteGapToWizardStep(gap)));
    setResumeHint(gap === "checkout" ? null : gap);
    return gap;
  };

  const handleRetry = () => {
    // After a declined card everything else is complete: go straight back to Pago.
    if (resumeToFirstIncomplete() === "checkout") setCheckoutPaymentReady(true);
  };

  const handlePrerequisiteMissing = (gap: RegistrationPrerequisiteGap) => {
    resumeToFirstIncomplete(gap);
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && handleClose()}>
      <DialogContent className={REGISTRATION_WIZARD_DIALOG_CONTENT_CLASS}>
        <DialogHeader className={REGISTRATION_WIZARD_HEADER_CLASS}>
          <div className={`${REGISTRATION_WIZARD_TITLE_CLASS} flex items-start justify-between gap-2`}>
            <div className="min-w-0 flex-1">
              <DialogTitle className="text-base font-bold text-foreground truncate">
                {waitlistClaimMode
                  ? t("registrationWizard.claimTitle")
                  : t("registrationWizard.title")}
              </DialogTitle>
              <p className="text-xs text-muted-foreground truncate">{category.name}</p>
            </div>
          </div>

          {step !== "result" && !waiverMisconfigured ? (
            <WizardProgress
              steps={displaySteps}
              currentIndex={displayStepIndex}
              stepOfLabel={stepOfLabel}
              nextStepHint={nextStepHint}
              variant="compact"
            />
          ) : null}
        </DialogHeader>

        <WizardFooterSlotContext.Provider value={footerSlot}>
        <div
          ref={wizardBodyRef}
          className={REGISTRATION_WIZARD_BODY_CLASS}
        >
          {waiverMisconfigured && step !== "result" ? (
            <div className="py-6 text-center space-y-3">
              <p className="text-sm text-destructive">{t("eventDetail.waiverNotConfigured")}</p>
              <p className="text-xs text-muted-foreground">{t("eventDetail.waiverNotConfiguredHint")}</p>
            </div>
          ) : null}

          {!waiverMisconfigured && step === "auth" && (
            <WizardAuthStep
              returnTo={
                eventSlug ? registrationEventPath({ eventSlug, simulationToken }) : undefined
              }
              onAuthed={() => {
                if (waitlistMode) return;
                dispatch(setWizardStep(stepAfterAuth));
              }}
            />
          )}

          {!waiverMisconfigured && waitlistMode && step === "auth" && token && joiningWaitlist ? (
            <div className="py-8 text-center text-muted-foreground text-sm">
              {t("eventDetail.joiningWaitlist")}
            </div>
          ) : null}

          {!waiverMisconfigured && !waitlistMode && step === "waiver" && registrationWaivers.length > 0 ? (
            <div className="space-y-3">
              {resumeHint === "waiver" ? (
                <div className="rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-xs text-muted-foreground">
                  <p className="font-medium text-foreground">
                    {t("registrationWizard.checkout.resumeIncompleteTitle")}
                  </p>
                  <p className="mt-0.5">
                    {t("registrationWizard.checkout.resumeIncompleteWaiver")}
                  </p>
                </div>
              ) : null}
              <WizardWaiverStep
                waivers={registrationWaivers}
                acceptedSignatures={waiverAcceptance}
                onAccepted={(signatures) => {
                  dispatch(setWaiverAcceptance(signatures));
                  setResumeHint(null);
                  dispatch(setWizardStep(stepAfterWaiver));
                }}
              />
            </div>
          ) : null}

          {!waiverMisconfigured && !waitlistMode && step === "extras" && hasExtras ? (
            <WizardExtrasStep
              extras={registrationExtras}
              onBack={
                stepBeforeExtras
                  ? () => dispatch(setWizardStep(stepBeforeExtras))
                  : undefined
              }
              serviceFeePercent={eventDetail.serviceFeePercent}
              feePresentation={eventDetail.feePresentation ?? "pass_through"}
              feeContext={buildClientFeeContext(eventDetail)}
              initialSelection={Object.fromEntries(
                selectedExtras.map((row) => [row.extraId, row.quantity]),
              )}
              profilePrefill={
                athleteUser
                  ? {
                      shirt_size: athleteUser.shirtSize ?? null,
                      city: athleteUser.city ?? null,
                    }
                  : undefined
              }
            />
          ) : null}

          {!waiverMisconfigured && !waitlistMode && step === "checkout" && (
            <div className="space-y-3">
              {resumeHint === "fields" ? (
                <div className="rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-xs text-muted-foreground">
                  <p className="font-medium text-foreground">
                    {t("registrationWizard.checkout.resumeIncompleteTitle")}
                  </p>
                  <p className="mt-0.5">
                    {t("registrationWizard.checkout.resumeIncompleteFields")}
                  </p>
                </div>
              ) : null}
              <WizardCheckoutStep
              key={category.id}
              slug={eventSlug}
              eventTitle={eventDetail.event.title}
              category={category}
              fields={registrationFields}
              serviceFeePercent={eventDetail.serviceFeePercent}
              feePresentation={eventDetail.feePresentation ?? "pass_through"}
              feeSource={eventDetail}
              idempotencyKey={idempotencyKey}
              eventCategories={eventDetail?.categories}
              restoredFieldValues={
                restoredFieldValues ??
                checkout?.fieldValues ??
                lastFieldValuesRef.current
              }
              checkoutPaymentReady={checkoutPaymentReady || Boolean(checkout)}
              onCheckoutPaymentReady={setCheckoutPaymentReady}
              onFieldValuesChange={(values) => {
                setRestoredFieldValues(values);
                lastFieldValuesRef.current = values;
                setResumeHint(null);
              }}
              needsWaiver={needsWaiver}
              hasWaiverAcceptance={Boolean(waiverAcceptance?.length)}
              onPrerequisiteMissing={handlePrerequisiteMissing}
              eventExtras={registrationExtras}
              onBack={
                stepBeforeCheckout
                  ? () => dispatch(setWizardStep(stepBeforeCheckout))
                  : undefined
              }
            />
            </div>
          )}

          {step === "result" && (
            <WizardResultStep
              success={!paymentFailed && Boolean(confirmResult?.success)}
              showInvite={!simulationToken}
              waitlistJoined={waitlistJoined}
              failureMessage={failureMessage}
              failureKind={failureKind}
              freeRegistration={
                checkout ? Number(checkout.amountCents) === 0 : Number(category?.price_cents ?? 0) === 0
              }
              confirmationEmail={confirmResult?.confirmationEmail ?? athleteUser?.email ?? null}
              registration={confirmResult?.registration}
              onRetry={handleRetry}
              onClose={handleClose}
              onViewRegistrations={handleViewRegistrations}
            />
          )}
        </div>
          <div ref={setFooterSlot} className={REGISTRATION_WIZARD_FOOTER_SLOT_CLASS} />
        </WizardFooterSlotContext.Provider>
      </DialogContent>
    </Dialog>
  );
}
