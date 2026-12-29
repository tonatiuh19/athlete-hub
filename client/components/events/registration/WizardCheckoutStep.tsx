import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useFormik } from "formik";
import { Loader2, Receipt } from "lucide-react";
import { useTranslation } from "react-i18next";
import type {
  DiscountValidateResponse,
  EventCategory,
  EventExtra,
  EventRegistrationField,
  FeePresentation,
  RegistrationCheckoutExtraLine,
} from "@shared/api";
import { computeDiscountedCheckoutWithExtras } from "@shared/checkoutBreakdown";
import {
  buildRegistrationFieldInitialValues,
  normalizeCheckoutFieldValues,
  normalizeRegistrationField,
  sortRegistrationFields,
} from "@shared/registrationFields";
import RegistrationFieldInput, {
  registrationFieldInputId,
} from "@/components/events/registration/RegistrationFieldInput";
import CheckoutDiscountField from "@/components/events/registration/CheckoutDiscountField";
import StripeCheckout from "@/components/events/registration/StripePaymentForm";
import MercadoPagoCheckout from "@/components/events/registration/MercadoPagoCheckout";
import { Button } from "@/components/ui/button";
import WizardBackButton from "@/components/events/registration/WizardBackButton";
import WizardStickyFooter from "@/components/events/registration/WizardStickyFooter";
import { Label } from "@/components/ui/label";
import { useAppDispatch, useAppSelector, useAppStore } from "@/store/hooks";
import {
  confirmRegistration,
  createRegistrationCheckout,
  applyCheckoutMsiPlan,
  applyCheckoutPaymentMethod,
  reportAsyncPaymentIssued,
  joinEventWaitlist,
  resetCheckoutSession,
  setCheckoutError,
  setDiscountCodeInput,
  setPaymentFailure,
  setAlreadyRegisteredResult,
  validateDiscountCode,
  changeRegistrationDistance,
  startCheckoutPayment,
  setPaymentBusy,
  acceptStageChange,
} from "@/store/slices/registrationCheckoutSlice";
import StageChangeNotice from "@/components/events/registration/StageChangeNotice";
import { reportStageClosed } from "@/store/stageClosed";
import DistanceConfirmCard from "@/components/events/registration/DistanceConfirmCard";
import {
  distinctDistanceCount,
  normalizePriceGroup,
  priceTierLabel,
  suggestPriceGroup,
} from "@shared/priceTiers";
import { formatPriceMxn } from "@/utils/eventFormat";
import { Link } from "react-router-dom";
import api, { athleteAuthHeaders } from "@/lib/api";
import {
  checkoutErrorIsEligibility,
  checkoutErrorMessage,
  checkoutErrorNeedsProfile,
  type CheckoutErrorPayload,
} from "@/utils/registrationCheckoutErrors";
import { resolveAppliedDiscountCode } from "@/utils/registrationCheckoutDiscount";
import { registrationCheckoutIsReady } from "@/utils/registrationCheckoutPayment";
import { buildRegistrationFieldsYupSchema } from "@/utils/registrationFieldsFormik";
import LegalConsentNotice from "@/components/legal/LegalConsentNotice";
import CheckoutMsiPlanSelector from "@/components/events/registration/CheckoutMsiPlanSelector";
import CheckoutPaymentMethodSelector from "@/components/events/registration/CheckoutPaymentMethodSelector";
import AsyncPaymentPendingCard from "@/components/events/registration/AsyncPaymentPendingCard";
import type { AsyncPaymentPendingInfo } from "@/components/events/registration/StripePaymentForm";
import { methodAllowedForAmount, type FeePlan, type PaymentMethodKey, type ProcessorKey } from "@shared/feePlans";
import { buildClientFeeContext } from "@/utils/clientFeeContext";
import CheckoutPriceBreakdown from "@/components/events/registration/CheckoutPriceBreakdown";
import { computeCheckoutBreakdownForMsiPlan } from "@shared/msi";
import type { MsiPlanMonths } from "@shared/msi";
import {
  prerequisiteGapFromCheckoutError,
  type RegistrationPrerequisiteGap,
} from "@/utils/registrationWizardPrerequisites";

export type CheckoutUiPhase = "details" | "payment";

interface WizardCheckoutStepProps {
  slug: string;
  eventTitle: string;
  category: EventCategory;
  fields: EventRegistrationField[];
  serviceFeePercent: number;
  feePresentation: FeePresentation;
  idempotencyKey: string;
  /** All event categories — 2+ distances turn on the distance confirmation. */
  eventCategories?: Array<{ id: number; name: string; price_group?: string | null }>;
  restoredFieldValues?: Record<string, string | boolean> | null;
  checkoutPaymentReady: boolean;
  onCheckoutPaymentReady: (ready: boolean) => void;
  /** Persist registration details when athlete continues to payment. */
  onFieldValuesChange?: (values: Record<string, string | boolean>) => void;
  needsWaiver?: boolean;
  hasWaiverAcceptance?: boolean;
  onPrerequisiteMissing?: (gap: RegistrationPrerequisiteGap) => void;
  eventExtras?: EventExtra[];
  /** Return to the step before checkout details (extras / waiver). */
  onBack?: () => void;
  /** v2 fee plan source from the event detail (null/absent = legacy percentage). */
  feeSource?: {
    feePlan?: FeePlan | null;
    checkoutProcessor?: ProcessorKey;
    enabledPaymentMethods?: PaymentMethodKey[];
  } | null;
}

/** v2 itemized fee lines (Triboo + IVA, processor + IVA). */
interface FeeLines {
  tribooFeeCents: number;
  tribooFeeIvaCents: number;
  processorFeeCents: number;
  processorFeeIvaCents: number;
  processor: ProcessorKey;
  method?: PaymentMethodKey | null;
}

function CheckoutOrderSummary({
  eventTitle,
  categoryName,
  priceCents,
  serviceFeeCents,
  totalCents,
  displayIvaCents,
  organizerFiscalNetCents,
  serviceFeePercent,
  feePresentation,
  discountPreview,
  language,
  extras = [],
  /** Compact: total-first row; expand for line items (mobile details step). */
  compact = false,
  feeLines = null,
}: {
  eventTitle: string;
  categoryName: string;
  priceCents: number;
  serviceFeeCents: number;
  totalCents: number;
  displayIvaCents?: number;
  organizerFiscalNetCents?: number;
  feePresentation: FeePresentation;
  serviceFeePercent: number;
  discountPreview: DiscountValidateResponse | null;
  language: string;
  extras?: RegistrationCheckoutExtraLine[];
  compact?: boolean;
  feeLines?: FeeLines | null;
}) {
  const { t } = useTranslation();
  const absorbAll = feePresentation === "absorb_all";

  // Lines show pre-discount amounts and the discount is itemized once, so the
  // rows always add up to the total. A discount can come off the registration,
  // the fee, or both (applies_to "total"); under absorb_all only the
  // registration part changes what the athlete pays.
  const discountValid = Boolean(discountPreview?.valid);
  const registrationDiscountCents = discountValid
    ? Math.max(0, (discountPreview?.originalPriceCents ?? priceCents) - priceCents)
    : 0;
  const feeDiscountCents =
    discountValid && !absorbAll
      ? Math.max(0, (discountPreview?.discountAmountCents ?? 0) - registrationDiscountCents)
      : 0;
  const shownDiscountCents = registrationDiscountCents + feeDiscountCents;

  const extrasTotalCents = extras.reduce((sum, line) => sum + line.totalCents, 0);
  const lineItems = (
    <div className="space-y-1 text-xs text-muted-foreground">
      <CheckoutPriceBreakdown
        feePresentation={feePresentation}
        listPriceCents={priceCents + registrationDiscountCents + extrasTotalCents}
        extras={extras.map((line) => ({
          key: line.extraId,
          name: line.name,
          quantity: line.quantity,
          totalCents: line.totalCents,
        }))}
        discountAmountCents={shownDiscountCents}
        discountCode={discountPreview?.code ?? null}
        feeParts={absorbAll ? null : feeLines}
        serviceFeeCents={serviceFeeCents}
        totalCents={totalCents}
        hideTotal={compact}
      />
      {absorbAll && displayIvaCents != null ? (
        <details className="pt-2 text-[11px] text-muted-foreground">
          <summary className="cursor-pointer text-muted-foreground">
            {t("registrationWizard.checkout.invoicePreviewToggle")}
          </summary>
          <div className="mt-2 space-y-1 pl-1">
            <div className="flex justify-between">
              <span>
                {t("registrationWizard.checkout.invoiceServiceFeePercent", {
                  percent: serviceFeePercent,
                })}
              </span>
              <span>{formatPriceMxn(serviceFeeCents, language)}</span>
            </div>
            <div className="flex justify-between">
              <span>{t("registrationWizard.checkout.invoiceIva")}</span>
              <span>{formatPriceMxn(displayIvaCents, language)}</span>
            </div>
            {organizerFiscalNetCents != null ? (
              <div className="flex justify-between">
                <span>
                  {t("registrationWizard.checkout.invoiceOrganizerPortion")}
                </span>
                <span>{formatPriceMxn(organizerFiscalNetCents, language)}</span>
              </div>
            ) : null}
          </div>
        </details>
      ) : null}
    </div>
  );

  if (compact) {
    return (
      <details open className="rounded-xl border border-border bg-muted/40 group">
        <summary className="flex items-center gap-3 p-3 cursor-pointer list-none [&::-webkit-details-marker]:hidden">
          <Receipt className="w-4 h-4 text-primary shrink-0" />
          <div className="flex-1 min-w-0">
            <p className="text-[11px] text-muted-foreground truncate">
              {categoryName}
            </p>
            <p className="text-sm font-bold text-primary tabular-nums">
              {t("checkoutBreakdown.total")}: {formatPriceMxn(totalCents, language)}
            </p>
          </div>
          <span className="text-[11px] text-muted-foreground shrink-0 group-open:hidden">
            {t("registrationWizard.checkout.summaryExpand")}
          </span>
          <span className="text-[11px] text-muted-foreground shrink-0 hidden group-open:inline">
            {t("registrationWizard.checkout.summaryCollapse")}
          </span>
        </summary>
        <div className="px-3 pb-3 pt-0 border-t border-border/60 mt-0">
          <p className="text-[11px] text-muted-foreground truncate py-2">
            {eventTitle}
          </p>
          {lineItems}
        </div>
      </details>
    );
  }

  return (
    <div className="rounded-xl border border-border bg-card/40 p-4">
      <div className="flex items-start gap-3">
        <Receipt className="w-5 h-5 text-primary shrink-0 mt-0.5" />
        <div className="flex-1 min-w-0">
          <p className="text-xs text-muted-foreground truncate">{eventTitle}</p>
          <p className="text-sm font-bold text-foreground">{categoryName}</p>
          <div className="mt-3">{lineItems}</div>
        </div>
      </div>
    </div>
  );
}

export default function WizardCheckoutStep({
  slug,
  eventTitle,
  category,
  fields,
  serviceFeePercent,
  feePresentation,
  idempotencyKey,
  eventCategories,
  restoredFieldValues,
  checkoutPaymentReady,
  onCheckoutPaymentReady,
  onFieldValuesChange,
  needsWaiver = false,
  hasWaiverAcceptance = false,
  onPrerequisiteMissing,
  eventExtras = [],
  onBack,
  feeSource = null,
}: WizardCheckoutStepProps) {
  const { t, i18n } = useTranslation();
  const dispatch = useAppDispatch();
  const store = useAppStore();
  const {
    checkout,
    paymentConfig,
    loadingConfig,
    loadingCheckout,
    loadingConfirm,
    loadingDiscount,
    discountPreview,
    discountCode,
    error,
    waiverAcceptance,
    joiningWaitlist,
    waitlistEntryId,
    waitlistClaimMode,
    pending3dsClientSecret,
    selectedExtras,
    extraFieldAnswers,
    simulationToken,
    loadingMsiPlan,
    discountError,
    stageClosed,
    stageChange,
  } = useAppSelector((s) => s.registrationCheckout);
  const athleteEmail = useAppSelector((s) => s.athleteAuth.user?.email);
  // Multi-distance events: the athlete must explicitly confirm the distance before paying.
  const needsDistanceConfirm =
    !waitlistClaimMode && distinctDistanceCount(eventCategories ?? []) >= 2;
  const distanceGroup =
    normalizePriceGroup(category.price_group) ?? suggestPriceGroup(category.name);
  const distanceLabel = distanceGroup ?? category.name;
  const distanceStage = distanceGroup
    ? priceTierLabel({ name: category.name, price_group: distanceGroup })
    : null;
  const [distanceConfirmed, setDistanceConfirmed] = useState(false);
  useEffect(() => {
    setDistanceConfirmed(false);
  }, [category.id]);
  const stageChangePending = Boolean(stageChange && !stageChange.accepted);
  const distanceBlocked = (needsDistanceConfirm && !distanceConfirmed) || stageChangePending;

  const [fieldsLocked, setFieldsLocked] = useState(false);
  const [discountInput, setDiscountInput] = useState(discountCode);
  const [pendingFieldValues, setPendingFieldValues] = useState<Record<
    string,
    string | boolean
  > | null>(null);
  const [waitlistOffered, setWaitlistOffered] = useState(false);
  const [checkoutNeedsProfile, setCheckoutNeedsProfile] = useState(false);
  const [checkoutIsEligibility, setCheckoutIsEligibility] = useState(false);
  const [discountRevalidateAttempted, setDiscountRevalidateAttempted] =
    useState(false);
  const checkoutEnsureInFlight = useRef(false);
  const enabledMethods: PaymentMethodKey[] = feeSource?.feePlan
    ? (feeSource.enabledPaymentMethods?.length ? feeSource.enabledPaymentMethods : ["card"])
    : ["card"];
  const [preferredMethod, setPreferredMethod] = useState<PaymentMethodKey>("card");
  const selectedMethod: PaymentMethodKey = checkout?.paymentMethod ?? preferredMethod;
  const [asyncPending, setAsyncPending] = useState<AsyncPaymentPendingInfo | null>(null);
  const [stripeBusy, setStripeBusy] = useState(false);
  // While the bank or Stripe is working, or a voucher is out, the price must not move.
  const paymentBusy = stripeBusy || loadingConfirm || Boolean(asyncPending) || Boolean(pending3dsClientSecret);
  useEffect(() => {
    dispatch(setPaymentBusy(paymentBusy));
  }, [dispatch, paymentBusy]);
  useEffect(() => () => void dispatch(setPaymentBusy(false)), [dispatch]);

  // Resumed checkout whose voucher was already issued: show it, there is nothing left to fill in.
  // A different checkout never inherits the previous one's voucher.
  const issuedVoucher = checkout?.issuedVoucher;
  useEffect(() => {
    setAsyncPending(issuedVoucher ? { kind: "oxxo", ...issuedVoucher } : null);
  }, [checkout?.paymentPublicUuid, issuedVoucher]);
  const previewFeeContext = useMemo(
    () => buildClientFeeContext(feeSource, { method: selectedMethod }),
    [feeSource, selectedMethod],
  );
  const showMethodPicker =
    Boolean(feeSource?.feePlan) &&
    (feeSource?.checkoutProcessor ?? "stripe") === "stripe" &&
    enabledMethods.length > 1;

  const normalizedFields = useMemo(
    () => sortRegistrationFields(fields).map(normalizeRegistrationField),
    [fields],
  );

  const uiPhase: CheckoutUiPhase =
    checkout || checkoutPaymentReady || fieldsLocked ? "payment" : "details";

  const appliedDiscountCode = resolveAppliedDiscountCode(
    discountPreview,
    discountCode,
  );

  const absorbAll = feePresentation === "absorb_all";
  const priceCents = discountPreview?.priceCents ?? category.price_cents;
  const displayIvaCents =
    discountPreview?.displayIvaCents ?? category.display_iva_cents;
  const organizerFiscalNetCents =
    discountPreview?.organizerFiscalNetCents ??
    category.organizer_fiscal_net_cents;

  const previewExtraLines = useMemo(() => {
    if (checkout?.extras?.length) return checkout.extras;
    return selectedExtras
      .map((row) => {
        const extra = eventExtras.find((e) => e.id === row.extraId);
        if (!extra) return null;
        return {
          extraId: extra.id,
          name: extra.name,
          quantity: row.quantity,
          unitPriceCents: extra.price_cents,
          totalCents: extra.price_cents * row.quantity,
        };
      })
      .filter(Boolean) as RegistrationCheckoutExtraLine[];
  }, [checkout?.extras, selectedExtras, eventExtras]);

  const previewExtrasSubtotal =
    checkout?.extrasSubtotalCents ??
    previewExtraLines.reduce((sum, line) => sum + line.totalCents, 0);

  // Same pricing as the server: a fee-side discount still applies once extras are added.
  const previewDiscountCents = discountPreview?.valid ? discountPreview.discountAmountCents : 0;
  const combinedCheckoutPreview = useMemo(
    () =>
      computeDiscountedCheckoutWithExtras({
        categoryListPriceCents: category.price_cents,
        discountedListPriceCents: priceCents,
        discountAmountCents: previewDiscountCents,
        extrasSubtotalCents: previewExtrasSubtotal,
        serviceFeePercent,
        feePresentation,
        feeContext: previewFeeContext,
      }),
    [
      category.price_cents,
      priceCents,
      previewDiscountCents,
      previewExtrasSubtotal,
      serviceFeePercent,
      feePresentation,
      previewFeeContext,
    ],
  );

  /** Athlete total per method for the picker (preview mirrors server pricing). */
  const methodTotals = useMemo(() => {
    const out: Partial<Record<PaymentMethodKey, number>> = {};
    if (!showMethodPicker) return out;
    for (const m of enabledMethods) {
      out[m] = computeDiscountedCheckoutWithExtras({
        categoryListPriceCents: category.price_cents,
        discountedListPriceCents: priceCents,
        discountAmountCents: previewDiscountCents,
        extrasSubtotalCents: previewExtrasSubtotal,
        serviceFeePercent,
        feePresentation,
        feeContext: buildClientFeeContext(feeSource, { method: m }),
      }).athleteTotalCents;
    }
    if (checkout?.amountCents != null) out[selectedMethod] = checkout.amountCents;
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    showMethodPicker,
    enabledMethods.join(","),
    category.price_cents,
    priceCents,
    previewDiscountCents,
    previewExtrasSubtotal,
    serviceFeePercent,
    feePresentation,
    feeSource,
    checkout?.amountCents,
    selectedMethod,
  ]);

  const feeLines: FeeLines | null = checkout?.feeBreakdown
    ? checkout.feeBreakdown
    : combinedCheckoutPreview.feeModel === "v2" && previewFeeContext
      ? {
          tribooFeeCents: combinedCheckoutPreview.tribooFeeCents ?? 0,
          tribooFeeIvaCents: combinedCheckoutPreview.tribooFeeIvaCents ?? 0,
          processorFeeCents: combinedCheckoutPreview.processorFeeCents ?? 0,
          processorFeeIvaCents: combinedCheckoutPreview.processorFeeIvaCents ?? 0,
          processor: previewFeeContext.processor,
          method: previewFeeContext.method,
        }
      : null;

  const handlePaymentMethodSelect = useCallback(
    async (method: PaymentMethodKey) => {
      if (method === selectedMethod) return;
      setPreferredMethod(method);
      if (!checkout?.paymentPublicUuid) return;
      await dispatch(
        applyCheckoutPaymentMethod({
          slug,
          paymentPublicUuid: checkout.paymentPublicUuid,
          paymentMethod: method,
        }),
      );
    },
    [checkout?.paymentPublicUuid, dispatch, selectedMethod, slug],
  );

  const totalCents =
    checkout?.amountCents ?? combinedCheckoutPreview.athleteTotalCents;
  const serviceFeeCents =
    checkout?.serviceFeeCents ?? combinedCheckoutPreview.serviceFeeCents;

  const msiMonthlyPreview = useMemo(() => {
    if (!checkout?.msiAvailable) return undefined;
    const list = Number(
      checkout.listPriceCents ?? combinedCheckoutPreview.listPriceCents,
    );
    const out: Partial<Record<MsiPlanMonths, number>> = {};
    for (const plan of checkout.msiAllowedPlans ?? [3, 6, 9]) {
      const bd = computeCheckoutBreakdownForMsiPlan({
        listPriceCents: list,
        baseServiceFeePercent: serviceFeePercent,
        feePresentation,
        planMonths: plan,
        feeContext: previewFeeContext,
      });
      out[plan] = Math.ceil(bd.athleteTotalCents / plan);
    }
    return out;
  }, [
    checkout?.msiAvailable,
    checkout?.msiAllowedPlans,
    checkout?.listPriceCents,
    combinedCheckoutPreview.listPriceCents,
    serviceFeePercent,
    feePresentation,
    previewFeeContext,
  ]);

  const handleMsiPlanSelect = useCallback(
    async (plan: MsiPlanMonths | null) => {
      if (!checkout?.paymentPublicUuid || !checkout.msiAvailable) return;
      if ((checkout.msiPlanMonths ?? null) === plan) return;
      await dispatch(
        applyCheckoutMsiPlan({
          slug,
          paymentPublicUuid: checkout.paymentPublicUuid,
          planMonths: plan,
        }),
      );
    },
    [
      checkout?.paymentPublicUuid,
      checkout?.msiAvailable,
      checkout?.msiPlanMonths,
      dispatch,
      slug,
    ],
  );

  const handleCheckout = useCallback(
    async (values: Record<string, string | boolean>) => {
      if (needsWaiver && !hasWaiverAcceptance) {
        onPrerequisiteMissing?.("waiver");
        return;
      }
      const fieldValues = normalizeCheckoutFieldValues(
        values,
        normalizedFields,
      );
      onFieldValuesChange?.(fieldValues);
      const result = await dispatch(
        createRegistrationCheckout({
          slug,
          categoryId: category.id,
          fieldValues,
          idempotencyKey,
          waiverSignatures: waiverAcceptance ?? undefined,
          discountCode: appliedDiscountCode,
          waitlistEntryId: waitlistClaimMode
            ? (waitlistEntryId ?? undefined)
            : undefined,
          selectedExtras:
            selectedExtras.length > 0 ? selectedExtras : undefined,
          extraFieldAnswers:
            extraFieldAnswers.length > 0 ? extraFieldAnswers : undefined,
          simulationToken: simulationToken || undefined,
          paymentMethod: feeSource?.feePlan ? preferredMethod : undefined,
        }),
      );
      if (createRegistrationCheckout.fulfilled.match(result)) {
        setFieldsLocked(true);
        setWaitlistOffered(false);
        onCheckoutPaymentReady(true);
        // Never auto-confirm $0 — athlete must review discount / free total and tap Confirm.
      } else if (createRegistrationCheckout.rejected.match(result)) {
        const payload = result.payload as CheckoutErrorPayload;
        // The wizard is already moving to the stage on sale now.
        if (store.getState().registrationCheckout.stageClosed) return;
        if (payload === "WAITLIST_AVAILABLE") {
          setWaitlistOffered(true);
          return;
        }
        if (payload === "ALREADY_REGISTERED") {
          dispatch(
            setAlreadyRegisteredResult(
              t("registrationWizard.checkout.alreadyRegistered"),
            ),
          );
          return;
        }
        const message = checkoutErrorMessage(payload, t);
        const gap = prerequisiteGapFromCheckoutError(
          typeof payload === "string" ? payload : (payload?.message ?? message),
        );
        if (gap && onPrerequisiteMissing) {
          onPrerequisiteMissing(gap);
          return;
        }
        setCheckoutNeedsProfile(checkoutErrorNeedsProfile(payload));
        setCheckoutIsEligibility(checkoutErrorIsEligibility(payload));
        dispatch(setCheckoutError(message));
      }
    },
    [
      appliedDiscountCode,
      category.id,
      dispatch,
      hasWaiverAcceptance,
      idempotencyKey,
      needsWaiver,
      normalizedFields,
      onCheckoutPaymentReady,
      onFieldValuesChange,
      onPrerequisiteMissing,
      slug,
      t,
      waitlistClaimMode,
      waitlistEntryId,
      waiverAcceptance,
      selectedExtras,
      extraFieldAnswers,
      simulationToken,
      feeSource?.feePlan,
      preferredMethod,
    ],
  );

  const formik = useFormik({
    enableReinitialize: true,
    initialValues: {
      ...buildRegistrationFieldInitialValues(normalizedFields),
      ...(restoredFieldValues ?? {}),
    },
    validationSchema: buildRegistrationFieldsYupSchema(normalizedFields, t),
    onSubmit: async (values) => {
      if (distanceBlocked) {
        dispatch(setCheckoutError(t("eventDetail.distancePicker.confirmRequired")));
        return;
      }
      if (needsWaiver && !hasWaiverAcceptance) {
        onPrerequisiteMissing?.("waiver");
        return;
      }
      const normalized = normalizeCheckoutFieldValues(values, normalizedFields);
      setPendingFieldValues(normalized);
      onFieldValuesChange?.(normalized);
      setFieldsLocked(true);
      onCheckoutPaymentReady(true);
      setCheckoutIsEligibility(false);
      dispatch(setCheckoutError(null));
    },
  });

  useEffect(() => {
    if (uiPhase !== "payment") return;
    if (needsWaiver && !hasWaiverAcceptance) {
      onPrerequisiteMissing?.("waiver");
    }
  }, [uiPhase, needsWaiver, hasWaiverAcceptance, onPrerequisiteMissing]);

  useEffect(() => {
    if (checkout) {
      setFieldsLocked(true);
      onCheckoutPaymentReady(true);
      if (checkout.fieldValues) {
        setPendingFieldValues(checkout.fieldValues);
      }
    }
  }, [checkout, onCheckoutPaymentReady]);

  useEffect(() => {
    if (discountCode && !discountInput) {
      setDiscountInput(discountCode);
    }
  }, [discountCode, discountInput]);

  useEffect(() => {
    if (uiPhase !== "payment" || discountRevalidateAttempted) return;
    // Once, on entering Pago: revalidate a code restored from the session. Codes typed
    // afterwards go through Aplicar — validating per keystroke flashed "invalid" errors.
    setDiscountRevalidateAttempted(true);
    if (!discountCode.trim() || discountPreview?.valid) return;
    void dispatch(
      validateDiscountCode({
        slug,
        code: discountCode.trim(),
        categoryId: category.id,
      }),
    );
  }, [
    uiPhase,
    discountCode,
    discountPreview,
    discountRevalidateAttempted,
    dispatch,
    slug,
    category.id,
  ]);

  const amountLabel = useMemo(
    () => formatPriceMxn(checkout?.amountCents ?? totalCents, i18n.language),
    [checkout, totalCents, i18n.language],
  );

  const handleStripeSuccess = async (paymentIntentId: string) => {
    if (!checkout) return;
    await dispatch(
      confirmRegistration({
        slug,
        paymentPublicUuid: checkout.paymentPublicUuid,
        paymentIntentId,
      }),
    );
  };

  const handlePayWithSavedCard = async (paymentMethodId: string) => {
    if (!checkout) return;
    await dispatch(
      confirmRegistration({
        slug,
        paymentPublicUuid: checkout.paymentPublicUuid,
        paymentMethodId,
      }),
    );
  };

  const handleBeforeCharge = async (): Promise<boolean> => {
    if (!checkout) return false;
    const result = await dispatch(
      startCheckoutPayment({ slug, paymentPublicUuid: checkout.paymentPublicUuid }),
    );
    if (startCheckoutPayment.fulfilled.match(result)) return true;
    if (!store.getState().registrationCheckout.stageClosed) {
      dispatch(setCheckoutError(result.payload ?? t("registrationWizard.stageChange.checkFailed")));
    }
    return false;
  };

  const handleFreeConfirm = async () => {
    if (!checkout || checkout.amountCents > 0 || loadingConfirm) return;
    await dispatch(
      confirmRegistration({
        slug,
        paymentPublicUuid: checkout.paymentPublicUuid,
      }),
    );
  };

  const handleStripeError = (message: string) => {
    dispatch(setPaymentFailure(message));
  };

  const handleApplyDiscount = () => {
    dispatch(
      validateDiscountCode({
        slug,
        code: discountInput.trim(),
        categoryId: category.id,
      }),
    );
  };

  const handleDiscountInputChange = (value: string) => {
    setDiscountInput(value);
    dispatch(setDiscountCodeInput(value));
    setCheckoutIsEligibility(false);
    dispatch(setCheckoutError(null));
  };

  const handleBackFromDetails = () => {
    if (!onBack) return;
    const draft = normalizeCheckoutFieldValues(formik.values, normalizedFields);
    if (Object.keys(draft).length > 0) {
      setPendingFieldValues(draft);
      onFieldValuesChange?.(draft);
    }
    onBack();
  };

  const handleBackToDetails = () => {
    if (loadingCheckout || loadingConfirm) return;
    const keep =
      pendingFieldValues ??
      checkout?.fieldValues ??
      restoredFieldValues ??
      normalizeCheckoutFieldValues(formik.values, normalizedFields);
    dispatch(resetCheckoutSession());
    setFieldsLocked(false);
    onCheckoutPaymentReady(false);
    if (keep && Object.keys(keep).length > 0) {
      setPendingFieldValues(keep);
      onFieldValuesChange?.(keep);
      void formik.setValues({
        ...buildRegistrationFieldInitialValues(normalizedFields),
        ...keep,
      });
    }
  };

  const handlePreparePayment = useCallback(async () => {
    const values =
      pendingFieldValues ??
      checkout?.fieldValues ??
      normalizeCheckoutFieldValues(formik.values, normalizedFields);
    await handleCheckout(values);
  }, [
    pendingFieldValues,
    checkout?.fieldValues,
    formik.values,
    normalizedFields,
    handleCheckout,
  ]);

  const showMp = Boolean(
    registrationCheckoutIsReady(checkout, totalCents, appliedDiscountCode) &&
    checkout &&
    checkout.amountCents > 0 &&
    checkout.provider === "mercadopago" &&
    checkout.mpPreferenceId &&
    checkout.mpPublicKey,
  );

  const showStripe = Boolean(
    registrationCheckoutIsReady(checkout, totalCents, appliedDiscountCode) &&
    checkout &&
    checkout.amountCents > 0 &&
    checkout.provider !== "mercadopago" &&
    checkout.clientSecret &&
    paymentConfig?.publishableKey,
  );

  const hasBlockingFileField = normalizedFields.some(
    (f) => f.field_type === "file" && f.is_required,
  );

  const paymentLocked = loadingCheckout || loadingConfirm || loadingMsiPlan;

  const preparingPayment =
    uiPhase === "payment" &&
    (loadingConfig ||
      loadingCheckout ||
      (!registrationCheckoutIsReady(
        checkout,
        totalCents,
        appliedDiscountCode,
      ) &&
        !error &&
        totalCents >= 0));

  useEffect(() => {
    if (uiPhase !== "payment") return;
    if (loadingDiscount || loadingCheckout || checkoutEnsureInFlight.current)
      return;
    // Never re-create the checkout while its payment is being confirmed (same idempotency key).
    if (loadingConfirm) return;
    if (registrationCheckoutIsReady(checkout, totalCents, appliedDiscountCode))
      return;
    if (error && error !== "WAITLIST_AVAILABLE") return;
    // The wizard is moving to the current price stage; don't ask for the closed one again.
    if (stageClosed) return;
    // Nothing is prepared at a new price the runner hasn't accepted yet.
    if (stageChangePending) return;

    const values =
      pendingFieldValues ??
      checkout?.fieldValues ??
      normalizeCheckoutFieldValues(formik.values, normalizedFields);

    // Stripe needs publishable key; MP does not use Stripe config
    const needsStripeKey = checkout?.provider !== "mercadopago";
    if (
      totalCents > 0 &&
      needsStripeKey &&
      !paymentConfig?.publishableKey &&
      !checkout
    ) {
      // still allow first checkout create — server decides rail
    }

    checkoutEnsureInFlight.current = true;
    void handleCheckout(values).finally(() => {
      checkoutEnsureInFlight.current = false;
    });
  }, [
    uiPhase,
    totalCents,
    appliedDiscountCode,
    checkout,
    loadingDiscount,
    loadingCheckout,
    loadingConfirm,
    loadingConfig,
    paymentConfig?.publishableKey,
    error,
    stageClosed,
    stageChangePending,
    pendingFieldValues,
    formik.values,
    normalizedFields,
    handleCheckout,
  ]);

  const handleMpCardPay = async (payload: {
    token: string;
    paymentMethodId: string;
    installments: number;
  }) => {
    if (!checkout) return;
    try {
      const { data } = await api.post<{
        success?: boolean;
        pending?: boolean;
        error?: string;
      }>(
        `/events/${slug}/register/mp/pay`,
        {
          paymentPublicUuid: checkout.paymentPublicUuid,
          token: payload.token,
          paymentMethodId: payload.paymentMethodId,
          installments: payload.installments,
        },
        { headers: athleteAuthHeaders },
      );
      if (data.pending) {
        dispatch(
          setCheckoutError(t("registrationWizard.payment.mpPendingOxxo")),
        );
        return;
      }
      if (data.success) {
        await dispatch(
          confirmRegistration({
            slug,
            paymentPublicUuid: checkout.paymentPublicUuid,
          }),
        );
      } else {
        dispatch(
          setPaymentFailure(
            data.error || t("registrationWizard.payment.failed"),
          ),
        );
      }
    } catch (err: unknown) {
      if (reportStageClosed(dispatch, "single", err)) return;
      const ax = err as { response?: { data?: { error?: string } } };
      dispatch(
        setPaymentFailure(
          ax.response?.data?.error || t("registrationWizard.payment.failed"),
        ),
      );
    }
  };

  const renderWaitlistOffer = () =>
    waitlistOffered ? (
      <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 space-y-3">
        <p className="text-sm text-amber-200">
          {t("registrationWizard.checkout.soldOutWaitlistHint")}
        </p>
        <Button
          type="button"
          disabled={joiningWaitlist}
          onClick={() =>
            dispatch(joinEventWaitlist({ slug, categoryId: category.id }))
          }
          className="w-full bg-amber-500/10 text-amber-400 border border-amber-500/40"
        >
          {joiningWaitlist ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            t("eventDetail.joinWaitlist")
          )}
        </Button>
      </div>
    ) : null;

  const renderCheckoutError = () =>
    error && error !== "WAITLIST_AVAILABLE" ? (
      <div className="space-y-2">
        <p className="text-sm text-destructive">{error}</p>
        {checkoutNeedsProfile ? (
          <Button
            asChild
            size="sm"
            variant="outline"
            className="border-primary/40"
          >
            <Link to="/portal/profile">
              {t("eventDetail.completeProfileCta")}
            </Link>
          </Button>
        ) : null}
      </div>
    ) : null;

  return (
    <div className="space-y-6">
      {athleteEmail ? (
        <div className="rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-xs text-muted-foreground">
          {t("registrationWizard.checkout.purchasingAs", {
            email: athleteEmail,
          })}
        </div>
      ) : null}
      {uiPhase === "details" ? (
        <div className="space-y-4">
          {stageChange ? (
            <StageChangeNotice
              change={stageChange}
              onAccept={() => {
                dispatch(acceptStageChange());
                // Same distance, already on screen with its new price: one tap is enough.
                setDistanceConfirmed(true);
              }}
            />
          ) : null}

          <CheckoutOrderSummary
            eventTitle={eventTitle}
            categoryName={category.name}
            priceCents={priceCents}
            serviceFeeCents={serviceFeeCents}
            totalCents={totalCents}
            displayIvaCents={displayIvaCents}
            organizerFiscalNetCents={organizerFiscalNetCents}
            feePresentation={feePresentation}
            serviceFeePercent={serviceFeePercent}
            discountPreview={discountPreview}
            language={i18n.language}
            extras={previewExtraLines}
            compact
            feeLines={feeLines}
          />

          {needsDistanceConfirm ? (
            <DistanceConfirmCard
              distance={distanceLabel}
              stage={distanceStage}
              confirmed={distanceConfirmed}
              onConfirmedChange={setDistanceConfirmed}
              onChange={() => dispatch(changeRegistrationDistance())}
              disabled={fieldsLocked}
            />
          ) : null}

          {normalizedFields.length > 0 ? (
            <form
              id="registration-details-form"
              onSubmit={formik.handleSubmit}
              className="space-y-4"
            >
              <h3 className="text-sm font-bold text-foreground">
                {t("registrationWizard.checkout.prerequisites")}
              </h3>
              <p className="text-xs text-muted-foreground -mt-2">
                {t("registrationWizard.checkout.prerequisitesHint")}
              </p>

              {hasBlockingFileField ? (
                <p className="text-sm text-destructive rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2">
                  {t("registrationWizard.checkout.fileRequiredBlocked")}
                </p>
              ) : null}

              {normalizedFields.map((field) => {
                const fieldError = formik.errors[field.field_key];
                const fieldTouched = formik.touched[field.field_key];
                const showFieldError = Boolean(fieldTouched && fieldError);

                return (
                  <div key={field.id} className="space-y-2">
                    {field.field_type !== "checkbox" ? (
                      <Label
                        htmlFor={registrationFieldInputId(field.field_key)}
                        className="text-muted-foreground"
                      >
                        {field.label}
                        {field.is_required ? " *" : ""}
                      </Label>
                    ) : null}

                    <RegistrationFieldInput
                      field={field}
                      invalid={showFieldError}
                      value={
                        formik.values[field.field_key] ??
                        (field.field_type === "checkbox" ? false : "")
                      }
                      disabled={fieldsLocked}
                      onValueChange={(key, val) => {
                        formik.setFieldValue(key, val);
                        formik.setFieldTouched(key, true, false);
                      }}
                      onBlur={(key) => formik.setFieldTouched(key, true)}
                    />

                    {showFieldError ? (
                      <p className="text-xs text-destructive">
                        {String(fieldError)}
                      </p>
                    ) : null}
                  </div>
                );
              })}

              {renderCheckoutError()}
              {renderWaitlistOffer()}

              <LegalConsentNotice variant="checkout" />
            </form>
          ) : (
            <div className="space-y-3">
              {waitlistClaimMode ? (
                <div className="rounded-xl border border-primary/30 bg-primary/5 p-3 text-sm text-primary">
                  {t("registrationWizard.checkout.claimHint")}
                </div>
              ) : null}
              {renderCheckoutError()}
              {renderWaitlistOffer()}
              <LegalConsentNotice variant="checkout" />
            </div>
          )}

          <WizardStickyFooter>
            {onBack ? (
              <WizardBackButton onClick={handleBackFromDetails} />
            ) : null}
            {normalizedFields.length > 0 ? (
              <Button
                type="submit"
                form="registration-details-form"
                disabled={fieldsLocked || hasBlockingFileField || distanceBlocked}
                className="flex-1 bg-primary text-primary-foreground hover:bg-primary/90 shadow-md"
              >
                {t("registrationWizard.checkout.continueToPayment")}
              </Button>
            ) : (
              <Button
                type="button"
                disabled={distanceBlocked}
                onClick={() => {
                  setPendingFieldValues({});
                  onFieldValuesChange?.({});
                  setFieldsLocked(true);
                  onCheckoutPaymentReady(true);
                  dispatch(setCheckoutError(null));
                }}
                className="flex-1 bg-primary text-primary-foreground hover:bg-primary/90 shadow-md"
              >
                {t("registrationWizard.checkout.continueToPayment")}
              </Button>
            )}
          </WizardStickyFooter>
        </div>
      ) : (
        <>
          <WizardBackButton
            onClick={handleBackToDetails}
            disabled={loadingCheckout || loadingConfirm}
            className="h-9"
          />

          <CheckoutOrderSummary
            eventTitle={eventTitle}
            categoryName={category.name}
            priceCents={priceCents}
            serviceFeeCents={serviceFeeCents}
            totalCents={totalCents}
            displayIvaCents={displayIvaCents}
            organizerFiscalNetCents={organizerFiscalNetCents}
            feePresentation={feePresentation}
            serviceFeePercent={serviceFeePercent}
            discountPreview={discountPreview}
            language={i18n.language}
            extras={previewExtraLines}
            feeLines={feeLines}
          />

          <div className="space-y-4 pt-1 border-t border-border/60">
            <div>
              <h3 className="text-sm font-bold text-foreground">
                {t("registrationWizard.payment.title")}
              </h3>
              <p className="text-xs text-muted-foreground mt-1">
                {t(
                  selectedMethod === "card"
                    ? "registrationWizard.checkout.paymentSectionHint"
                    : "registrationWizard.checkout.paymentSectionHintAsync",
                )}
              </p>
            </div>

            <CheckoutDiscountField
              value={discountInput}
              onChange={handleDiscountInputChange}
              onApply={handleApplyDiscount}
              loading={loadingDiscount}
              disabled={paymentLocked || Boolean(asyncPending)}
              preview={discountPreview}
              error={discountError}
            />

            {showMethodPicker && !asyncPending ? (
              <CheckoutPaymentMethodSelector
                methods={enabledMethods.filter(
                  (m) => m === selectedMethod || methodAllowedForAmount(m, methodTotals[m] ?? 0),
                )}
                selected={selectedMethod}
                totalsCents={methodTotals}
                loading={loadingMsiPlan}
                disabled={paymentLocked || loadingConfirm}
                onSelect={(m) => void handlePaymentMethodSelect(m)}
              />
            ) : null}

            {asyncPending ? (
              <AsyncPaymentPendingCard info={asyncPending} paymentPublicUuid={checkout?.paymentPublicUuid} />
            ) : null}

            {checkout?.msiAvailable && showStripe ? (
              <CheckoutMsiPlanSelector
                allowedPlans={checkout.msiAllowedPlans}
                selectedPlan={checkout.msiPlanMonths ?? null}
                monthlyPreviewCents={msiMonthlyPreview}
                loading={loadingMsiPlan}
                disabled={paymentLocked || loadingConfirm}
                onSelect={(plan) => void handleMsiPlanSelect(plan)}
              />
            ) : null}

            {renderCheckoutError()}
            {renderWaitlistOffer()}

            {preparingPayment ? (
              <div className="rounded-xl border border-border bg-card/60 p-6 flex flex-col items-center gap-3 text-muted-foreground">
                <Loader2 className="w-6 h-6 animate-spin text-primary" />
                <p className="text-xs text-center">
                  {t("registrationWizard.payment.preparing")}
                </p>
              </div>
            ) : null}

            {!preparingPayment &&
            totalCents > 0 &&
            !showStripe &&
            !showMp &&
            !paymentConfig?.publishableKey &&
            checkout?.provider !== "mercadopago" ? (
              <p className="text-sm text-destructive rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2">
                {t("registrationWizard.payment.unavailable")}
              </p>
            ) : null}

            <LegalConsentNotice variant="checkout" />

            {!preparingPayment &&
            checkout &&
            checkout.amountCents === 0 &&
            registrationCheckoutIsReady(
              checkout,
              totalCents,
              appliedDiscountCode,
            ) ? (
              <div className="space-y-3 rounded-xl border border-accent/40 bg-accent/5 p-4">
                <div>
                  <h4 className="text-sm font-bold text-foreground">
                    {t("registrationWizard.payment.freeTitle")}
                  </h4>
                  <p className="text-xs text-muted-foreground mt-1">
                    {t("registrationWizard.payment.freeHint")}
                  </p>
                </div>
                {(checkout.discountAmountCents ??
                  discountPreview?.discountAmountCents ??
                  0) > 0 ? (
                  <div className="flex justify-between text-sm font-semibold text-success">
                    <span>
                      {t("registrationWizard.checkout.discountApplied")}
                    </span>
                    <span>
                      −
                      {formatPriceMxn(
                        checkout.discountAmountCents ??
                          discountPreview?.discountAmountCents ??
                          0,
                        i18n.language,
                      )}
                    </span>
                  </div>
                ) : null}
                <div className="flex justify-between text-sm font-bold text-primary border-t border-border/60 pt-2">
                  <span>{t("eventDetail.total")}</span>
                  <span>{formatPriceMxn(0, i18n.language)}</span>
                </div>
                <Button
                  type="button"
                  disabled={loadingConfirm || paymentLocked}
                  onClick={() => void handleFreeConfirm()}
                  className="w-full bg-primary text-primary-foreground hover:bg-primary/90"
                >
                  {loadingConfirm ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    t("registrationWizard.payment.confirmFree")
                  )}
                </Button>
              </div>
            ) : null}

            {showMp && checkout?.mpPreferenceId && checkout.mpPublicKey ? (
              <MercadoPagoCheckout
                publicKey={checkout.mpPublicKey}
                preferenceId={checkout.mpPreferenceId}
                initPoint={checkout.mpInitPoint}
                amountCents={totalCents}
                amountLabel={amountLabel}
                loading={loadingConfirm}
                onSubmitCard={handleMpCardPay}
                onCashOrWalletPending={() =>
                  dispatch(
                    setCheckoutError(
                      t("registrationWizard.payment.mpPendingOxxo"),
                    ),
                  )
                }
                onError={(message) => dispatch(setPaymentFailure(message))}
              />
            ) : null}

            {showStripe && checkout && paymentConfig && !asyncPending ? (
              <StripeCheckout
                method={selectedMethod}
                key={`${checkout.clientSecret}-${checkout.amountCents}-${checkout.msiPlanMonths ?? "contado"}-${selectedMethod}`}
                clientSecret={checkout.clientSecret!}
                publishableKey={paymentConfig.publishableKey}
                amountLabel={amountLabel}
                loading={loadingConfirm || loadingMsiPlan}
                actionClientSecret={pending3dsClientSecret}
                onBeforeCharge={handleBeforeCharge}
                onBusyChange={setStripeBusy}
                onStripeSuccess={handleStripeSuccess}
                onStripeError={handleStripeError}
                onPayWithSavedCard={selectedMethod === "card" ? handlePayWithSavedCard : undefined}
                serverConfirm={selectedMethod === "card" && checkout.msiPlanMonths != null}
                onAsyncPending={(info) => {
                  setAsyncPending(info);
                  if (checkout?.paymentPublicUuid) {
                    void dispatch(
                      reportAsyncPaymentIssued({
                        slug,
                        paymentPublicUuid: checkout.paymentPublicUuid,
                      }),
                    );
                  }
                }}
              />
            ) : null}

            {!preparingPayment &&
            !showStripe &&
            !showMp &&
            error &&
            error !== "WAITLIST_AVAILABLE" &&
            !checkoutIsEligibility ? (
              <Button
                type="button"
                disabled={loadingCheckout}
                onClick={() => void handlePreparePayment()}
                className="w-full bg-cyan/10 text-primary border border-cyan/40"
              >
                {loadingCheckout ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  t("registrationWizard.checkout.retryPaymentSetup")
                )}
              </Button>
            ) : null}
          </div>
        </>
      )}
    </div>
  );
}
