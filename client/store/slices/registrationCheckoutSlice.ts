import { createAsyncThunk, createSlice, type PayloadAction } from "@reduxjs/toolkit";
import { CHECKOUT_ALREADY_PAID } from "@/store/slices/groupRegistrationCheckoutSlice";
import { extractApiErrorMessage } from "@/utils/apiError";
import i18n from "@/i18n";
import {
  reportStageClosed,
  stageClosed,
  type StageChange,
  type StageReplacements,
} from "@/store/stageClosed";
import { stageChangeRow } from "@/utils/stageChange";
import api, { athleteAuthHeaders } from "@/lib/api";
import { shouldInvalidateCheckoutForDiscount } from "@/utils/registrationCheckoutDiscount";
import type {
  ConfirmRegistrationReject,
  DiscountValidateResponse,
  EventCategory,
  PaymentConfigResponse,
  PendingCheckoutItem,
  RegistrationCheckoutResponse,
  RegistrationConfirmResponse,
  RegistrationResumeResponse,
  WaitlistEntry,
  WaiverSignatureInput,
} from "@shared/api";

export type RegistrationWizardStep = "auth" | "waiver" | "extras" | "checkout" | "result";

export type RegistrationFailureKind = "payment" | "already_registered";

interface RegistrationCheckoutState {
  /** Athlete tapped "Cambiar" on their distance: event page reopens the distance picker. */
  distancePickerRequested: boolean;
  open: boolean;
  step: RegistrationWizardStep;
  eventSlug: string | null;
  simulationToken: string | null;
  category: EventCategory | null;
  selectedExtras: Array<{ extraId: number; quantity: number }>;
  extraFieldAnswers: Array<{
    extraId: number;
    values: Record<string, string | boolean | Record<string, unknown>>;
  }>;
  waiverAcceptance: WaiverSignatureInput[] | null;
  paymentConfig: PaymentConfigResponse | null;
  checkout: RegistrationCheckoutResponse | null;
  discountPreview: DiscountValidateResponse | null;
  discountCode: string;
  waitlistJoined: WaitlistEntry | null;
  confirmResult: RegistrationConfirmResponse | null;
  paymentFailed: boolean;
  failureMessage: string | null;
  /** Why the result step is a failure: a declined / failed payment, or the athlete is already in. */
  failureKind: RegistrationFailureKind | null;
  loadingConfig: boolean;
  loadingCheckout: boolean;
  loadingConfirm: boolean;
  loadingResume: boolean;
  loadingDiscount: boolean;
  /** Rejection message for the last discount-code validation (shown under the field). */
  discountError: string | null;
  joiningWaitlist: boolean;
  waitlistMode: boolean;
  waitlistClaimMode: boolean;
  waitlistEntryId: number | null;
  error: string | null;
  pending3dsClientSecret: string | null;
  pendingCheckout: PendingCheckoutItem | null;
  loadingPendingCheckout: boolean;
  loadingMsiPlan: boolean;
  /** Card / voucher confirmation running, or a voucher already issued: never swap the price now. */
  paymentBusy: boolean;
  /** The stage being paid closed; the wizard moves to the replacement and clears this. */
  stageClosed: StageReplacements | null;
  /** Old → new price the runner must accept before paying. */
  stageChange: StageChange | null;
}

const initialState: RegistrationCheckoutState = {
  distancePickerRequested: false,
  open: false,
  step: "auth",
  eventSlug: null,
  simulationToken: null,
  category: null,
  selectedExtras: [],
  extraFieldAnswers: [],
  waiverAcceptance: null,
  paymentConfig: null,
  checkout: null,
  discountPreview: null,
  discountCode: "",
  waitlistJoined: null,
  confirmResult: null,
  paymentFailed: false,
  failureMessage: null,
  failureKind: null,
  loadingConfig: false,
  loadingCheckout: false,
  loadingConfirm: false,
  loadingResume: false,
  loadingDiscount: false,
  discountError: null,
  joiningWaitlist: false,
  waitlistMode: false,
  waitlistClaimMode: false,
  waitlistEntryId: null,
  error: null,
  pending3dsClientSecret: null,
  pendingCheckout: null,
  loadingPendingCheckout: false,
  loadingMsiPlan: false,
  paymentBusy: false,
  stageClosed: null,
  stageChange: null,
};

const athleteRequest = { headers: athleteAuthHeaders };

export const fetchPaymentConfig = createAsyncThunk<
  PaymentConfigResponse,
  { simulationToken?: string | null } | void
>("registrationCheckout/fetchPaymentConfig", async (arg) => {
  const token = String(
    arg && typeof arg === "object" ? arg.simulationToken ?? "" : "",
  ).trim();
  if (token) {
    const { data } = await api.get<PaymentConfigResponse>(
      `/sim/${encodeURIComponent(token)}/stripe-config`,
    );
    return data;
  }
  const { data } = await api.get<PaymentConfigResponse>("/config/payments");
  return data;
});

export const validateDiscountCode = createAsyncThunk<
  DiscountValidateResponse,
  { slug: string; code: string; categoryId: number },
  { rejectValue: string }
>("registrationCheckout/validateDiscount", async (payload, { getState, rejectWithValue }) => {
  try {
    const simulationToken = (getState() as { registrationCheckout: { simulationToken: string | null } })
      .registrationCheckout.simulationToken;
    const { data } = await api.post<DiscountValidateResponse>(
      `/events/${payload.slug}/discount/validate`,
      {
        code: payload.code,
        categoryId: payload.categoryId,
        simulationToken: simulationToken || undefined,
      },
    );
    return data;
  } catch (e: unknown) {
    return rejectWithValue(extractApiErrorMessage(e, "Invalid discount code"));
  }
});

export const joinEventWaitlist = createAsyncThunk<
  WaitlistEntry,
  { slug: string; categoryId: number },
  { rejectValue: string }
>("registrationCheckout/joinWaitlist", async (payload, { getState, rejectWithValue }) => {
  try {
    const simulationToken = (getState() as { registrationCheckout: { simulationToken: string | null } })
      .registrationCheckout.simulationToken;
    const { data } = await api.post<{ entry: WaitlistEntry }>(
      `/events/${payload.slug}/waitlist`,
      { categoryId: payload.categoryId, simulationToken: simulationToken || undefined },
      athleteRequest,
    );
    return data.entry;
  } catch (e: unknown) {
    const err = e as { response?: { data?: { error?: string } } };
    return rejectWithValue(err?.response?.data?.error || "Could not join waitlist");
  }
});

export const createRegistrationCheckout = createAsyncThunk<
  RegistrationCheckoutResponse,
  {
    slug: string;
    categoryId: number;
    fieldValues: Record<string, string | boolean>;
    idempotencyKey: string;
    waiverSignatures?: WaiverSignatureInput[];
    /** @deprecated */
    waiverId?: number;
    /** @deprecated */
    waiverSignature?: string;
    discountCode?: string;
    waitlistEntryId?: number;
    selectedExtras?: Array<{ extraId: number; quantity: number }>;
    extraFieldAnswers?: Array<{
      extraId: number;
      values: Record<string, string | boolean | Record<string, unknown>>;
    }>;
    simulationToken?: string | null;
    /** v2 fee plan: method the fee is priced for (card default). */
    paymentMethod?: "card" | "oxxo" | "spei";
  },
  { rejectValue: string | { code?: string; message: string } }
>("registrationCheckout/createCheckout", async (payload, { dispatch, rejectWithValue }) => {
  const post = (idempotencyKey: string) =>
    api.post<RegistrationCheckoutResponse>(
      `/events/${payload.slug}/register/checkout`,
      {
        categoryId: payload.categoryId,
        fieldValues: payload.fieldValues,
        idempotencyKey,
        waiverSignatures: payload.waiverSignatures,
        waiverId: payload.waiverId,
        waiverSignature: payload.waiverSignature,
        discountCode: payload.discountCode,
        waitlistEntryId: payload.waitlistEntryId,
        selectedExtras: payload.selectedExtras,
        extraFieldAnswers: payload.extraFieldAnswers,
        simulationToken: payload.simulationToken || undefined,
        paymentMethod: payload.paymentMethod,
      },
      athleteRequest,
    );
  try {
    try {
      const { data } = await post(payload.idempotencyKey);
      return data;
    } catch (first: unknown) {
      // The checkout ID belongs to a payment already in flight for a different cart (an issued
      // OXXO voucher, or a charge whose webhook is pending): start a fresh checkout once.
      const code = (first as { response?: { data?: { code?: string } } })?.response?.data?.code;
      if (code !== CHECKOUT_ALREADY_PAID) throw first;
      const { data } = await post(crypto.randomUUID());
      return data;
    }
  } catch (e: unknown) {
    reportStageClosed(dispatch, "single", e);
    const err = e as {
      response?: { status?: number; data?: { error?: string; code?: string } };
    };
    if (
      err?.response?.status === 409 &&
      err?.response?.data?.code === "waitlist_available"
    ) {
      return rejectWithValue("WAITLIST_AVAILABLE");
    }
    if (
      err?.response?.status === 409 &&
      err?.response?.data?.code === "already_registered"
    ) {
      return rejectWithValue("ALREADY_REGISTERED");
    }
    const code = err?.response?.data?.code;
    const message = err?.response?.data?.error || "Checkout failed";
    return rejectWithValue({ code, message });
  }
});

export const applyCheckoutMsiPlan = createAsyncThunk<
  RegistrationCheckoutResponse,
  {
    slug: string;
    paymentPublicUuid: string;
    planMonths: 3 | 6 | 9 | null;
  },
  { rejectValue: string }
>("registrationCheckout/applyMsiPlan", async (payload, { dispatch, rejectWithValue }) => {
  try {
    const { data } = await api.post<RegistrationCheckoutResponse>(
      `/events/${payload.slug}/register/checkout/msi-plan`,
      {
        paymentPublicUuid: payload.paymentPublicUuid,
        planMonths: payload.planMonths,
      },
      athleteRequest,
    );
    return data;
  } catch (e: unknown) {
    reportStageClosed(dispatch, "single", e);
    const err = e as { response?: { data?: { error?: string } } };
    return rejectWithValue(
      err?.response?.data?.error || "Could not update installment plan",
    );
  }
});

/** v2 fee plan: reprice a pending checkout for card / OXXO / SPEI (Stripe rail). */
export const applyCheckoutPaymentMethod = createAsyncThunk<
  RegistrationCheckoutResponse,
  {
    slug: string;
    paymentPublicUuid: string;
    paymentMethod: "card" | "oxxo" | "spei";
  },
  { rejectValue: string }
>("registrationCheckout/applyPaymentMethod", async (payload, { dispatch, rejectWithValue }) => {
  try {
    const { data } = await api.post<RegistrationCheckoutResponse>(
      `/events/${payload.slug}/register/checkout/payment-method`,
      {
        paymentPublicUuid: payload.paymentPublicUuid,
        paymentMethod: payload.paymentMethod,
      },
      athleteRequest,
    );
    return data;
  } catch (e: unknown) {
    reportStageClosed(dispatch, "single", e);
    const err = e as { response?: { data?: { error?: string } } };
    return rejectWithValue(err?.response?.data?.error || "Could not change payment method");
  }
});

/** Runner pressed Pay: the server checks the price stage is still open before Stripe charges. */
export const startCheckoutPayment = createAsyncThunk<
  void,
  { slug: string; paymentPublicUuid: string },
  { rejectValue: string }
>("registrationCheckout/startPayment", async (payload, { dispatch, rejectWithValue }) => {
  try {
    await api.post(
      `/events/${payload.slug}/register/checkout/pay-start`,
      { paymentPublicUuid: payload.paymentPublicUuid },
      athleteRequest,
    );
  } catch (e: unknown) {
    reportStageClosed(dispatch, "single", e);
    return rejectWithValue(
      extractApiErrorMessage(e, i18n.t("registrationWizard.stageChange.checkFailed")),
    );
  }
});

/** OXXO voucher / SPEI CLABE issued — server verifies with Stripe and holds the spot. */
export const reportAsyncPaymentIssued = createAsyncThunk<
  { held: boolean },
  { slug: string; paymentPublicUuid: string },
  { rejectValue: string }
>("registrationCheckout/reportAsyncIssued", async (payload, { rejectWithValue }) => {
  try {
    const { data } = await api.post<{ ok: boolean; held: boolean }>(
      `/events/${payload.slug}/register/checkout/async-issued`,
      { paymentPublicUuid: payload.paymentPublicUuid },
      athleteRequest,
    );
    return { held: data.held };
  } catch (e: unknown) {
    const err = e as { response?: { data?: { error?: string } } };
    return rejectWithValue(err?.response?.data?.error || "Could not reserve your spot");
  }
});

export const confirmRegistration = createAsyncThunk<
  RegistrationConfirmResponse,
  {
    slug: string;
    paymentPublicUuid: string;
    paymentIntentId?: string;
    paymentMethodId?: string;
  },
  { rejectValue: ConfirmRegistrationReject }
>("registrationCheckout/confirm", async (payload, { dispatch, rejectWithValue }) => {
  try {
    const { data } = await api.post<RegistrationConfirmResponse>(
      `/events/${payload.slug}/register/confirm`,
      {
        paymentPublicUuid: payload.paymentPublicUuid,
        paymentIntentId: payload.paymentIntentId,
        paymentMethodId: payload.paymentMethodId,
      },
      athleteRequest,
    );
    return data;
  } catch (e: unknown) {
    reportStageClosed(dispatch, "single", e);
    const err = e as {
      response?: {
        status?: number;
        data?: {
          error?: string;
          requiresAction?: boolean;
          clientSecret?: string;
        };
      };
    };
    const data = err?.response?.data;
    if (err?.response?.status === 402 && data?.requiresAction && data?.clientSecret) {
      return rejectWithValue({
        message: data.error || "Additional authentication required",
        requiresAction: true,
        clientSecret: data.clientSecret,
      });
    }
    return rejectWithValue({
      message: data?.error || "Payment confirmation failed",
    });
  }
});

export const fetchPendingCheckout = createAsyncThunk<
  PendingCheckoutItem | null,
  string,
  { rejectValue: string }
>("registrationCheckout/fetchPendingCheckout", async (eventSlug, { rejectWithValue }) => {
  try {
    const { data } = await api.get<{ pending: PendingCheckoutItem[] }>(
      `/athlete/pending-checkout?eventSlug=${encodeURIComponent(eventSlug)}`,
      athleteRequest,
    );
    return data.pending[0] ?? null;
  } catch (e: unknown) {
    const err = e as { response?: { data?: { error?: string } } };
    return rejectWithValue(err?.response?.data?.error || "Could not load pending checkout");
  }
});

export const resumeRegistrationCheckout = createAsyncThunk<
  RegistrationResumeResponse,
  {
    slug: string;
    paymentPublicUuid?: string;
    idempotencyKey?: string;
    simulationToken?: string | null;
  },
  { rejectValue: string }
>("registrationCheckout/resume", async (payload, { dispatch, rejectWithValue }) => {
  try {
    const { data } = await api.post<RegistrationResumeResponse>(
      `/events/${payload.slug}/register/resume`,
      {
        paymentPublicUuid: payload.paymentPublicUuid,
        idempotencyKey: payload.idempotencyKey,
        simulationToken: payload.simulationToken || undefined,
      },
      athleteRequest,
    );
    return data;
  } catch (e: unknown) {
    reportStageClosed(dispatch, "single", e);
    const err = e as { response?: { data?: { error?: string } } };
    return rejectWithValue(err?.response?.data?.error || "Could not resume checkout");
  }
});

const slice = createSlice({
  name: "registrationCheckout",
  initialState,
  reducers: {
    openRegistrationWizard(
      state,
      action: PayloadAction<{
        slug: string;
        category: EventCategory;
        initialStep?: RegistrationWizardStep;
        waitlistMode?: boolean;
        waitlistClaimMode?: boolean;
        waitlistEntryId?: number;
        simulationToken?: string | null;
      }>,
    ) {
      state.open = true;
      state.eventSlug = action.payload.slug;
      state.simulationToken = action.payload.simulationToken ?? null;
      state.paymentBusy = false;
      state.stageClosed = null;
      state.stageChange = null;
      state.category = action.payload.category;
      state.waitlistMode = action.payload.waitlistMode ?? false;
      state.waitlistClaimMode = action.payload.waitlistClaimMode ?? false;
      state.waitlistEntryId = action.payload.waitlistEntryId ?? null;
      state.step = action.payload.initialStep ?? "auth";
      state.checkout = null;
      state.discountPreview = null;
      state.discountCode = "";
      state.discountError = null;
      state.waitlistJoined = null;
      state.confirmResult = null;
      state.waiverAcceptance = null;
      state.selectedExtras = [];
      state.extraFieldAnswers = [];
      state.paymentFailed = false;
      state.failureMessage = null;
      state.failureKind = null;
      state.error = null;
      state.pending3dsClientSecret = null;
    },
    /** Close the wizard and ask the event page to show "Elige tu distancia" again. */
    changeRegistrationDistance(state) {
      const pendingCheckout = state.pendingCheckout;
      const loadingPendingCheckout = state.loadingPendingCheckout;
      Object.assign(state, initialState);
      state.pendingCheckout = pendingCheckout;
      state.loadingPendingCheckout = loadingPendingCheckout;
      state.distancePickerRequested = true;
    },
    clearDistancePickerRequest(state) {
      state.distancePickerRequested = false;
    },
    closeRegistrationWizard(state) {
      const pendingCheckout = state.pendingCheckout;
      const loadingPendingCheckout = state.loadingPendingCheckout;
      Object.assign(state, initialState);
      state.pendingCheckout = pendingCheckout;
      state.loadingPendingCheckout = loadingPendingCheckout;
    },
    openRegistrationResult(
      state,
      action: PayloadAction<{
        slug: string;
        category: EventCategory;
        confirmResult: RegistrationConfirmResponse;
      }>,
    ) {
      state.open = true;
      state.eventSlug = action.payload.slug;
      state.category = action.payload.category;
      state.step = "result";
      state.confirmResult = action.payload.confirmResult;
      state.paymentFailed = !action.payload.confirmResult.success;
      state.failureMessage = action.payload.confirmResult.error ?? null;
      state.failureKind = action.payload.confirmResult.success ? null : "payment";
      state.pending3dsClientSecret = null;
    },
    clearPending3ds(state) {
      state.pending3dsClientSecret = null;
    },
    setWizardStep(state, action: PayloadAction<RegistrationWizardStep>) {
      state.step = action.payload;
      state.error = null;
    },
    setWaiverAcceptance(state, action: PayloadAction<WaiverSignatureInput[]>) {
      state.waiverAcceptance = action.payload;
      state.error = null;
    },
    setSelectedExtras(
      state,
      action: PayloadAction<Array<{ extraId: number; quantity: number }>>,
    ) {
      state.selectedExtras = action.payload;
      state.checkout = null;
      state.error = null;
    },
    setExtraFieldAnswers(
      state,
      action: PayloadAction<
        Array<{
          extraId: number;
          values: Record<string, string | boolean | Record<string, unknown>>;
        }>
      >,
    ) {
      state.extraFieldAnswers = action.payload;
      state.checkout = null;
      state.error = null;
    },
    /** Swap a resume stub for the hydrated category (same id) once event detail loads. */
    syncWizardCategory(state, action: PayloadAction<EventCategory>) {
      if (state.category?.id === action.payload.id) {
        state.category = action.payload;
      }
    },
    setCheckoutError(state, action: PayloadAction<string | null>) {
      state.error = action.payload;
    },
    setDiscountCodeInput(state, action: PayloadAction<string>) {
      state.discountCode = action.payload;
      state.discountPreview = null;
      state.discountError = null;
      // Do not invalidate checkout while the user is typing — wait for Apply.
    },
    clearDiscountPreview(state) {
      state.discountPreview = null;
      if (state.checkout?.discountCode || state.checkout?.discountAmountCents) {
        state.checkout = null;
        state.pending3dsClientSecret = null;
      }
    },
    setPaymentBusy(state, action: PayloadAction<boolean>) {
      state.paymentBusy = action.payload;
    },
    /** Move the open checkout to the stage on sale now. Typed answers and waivers are kept. */
    applyStageChange(
      state,
      action: PayloadAction<{
        from: EventCategory;
        to: EventCategory;
        waiverAcceptance: WaiverSignatureInput[] | null;
        selectedExtras: RegistrationCheckoutState["selectedExtras"];
        extraFieldAnswers: RegistrationCheckoutState["extraFieldAnswers"];
        step: RegistrationWizardStep;
      }>,
    ) {
      const { from, to, ...kept } = action.payload;
      state.stageClosed = null;
      state.stageChange = { rows: [stageChangeRow(String(to.id), from, to)], accepted: false };
      state.category = to;
      state.waitlistClaimMode = false;
      state.waitlistEntryId = null;
      state.waiverAcceptance = kept.waiverAcceptance;
      state.selectedExtras = kept.selectedExtras;
      state.extraFieldAnswers = kept.extraFieldAnswers;
      state.checkout = null;
      state.pendingCheckout = null;
      state.discountPreview = null;
      state.discountError = null;
      state.paymentFailed = false;
      state.failureMessage = null;
      state.failureKind = null;
      state.pending3dsClientSecret = null;
      state.error = null;
      state.step = kept.step;
    },
    /** The stage closed and nothing replaces it: back to the details with the reason. */
    stageClosedWithoutReplacement(state, action: PayloadAction<string>) {
      state.stageClosed = null;
      state.checkout = null;
      state.pendingCheckout = null;
      state.pending3dsClientSecret = null;
      state.error = action.payload;
    },
    acceptStageChange(state) {
      if (state.stageChange) state.stageChange.accepted = true;
    },
    setPaymentFailure(state, action: PayloadAction<string>) {
      state.paymentFailed = true;
      state.failureMessage = action.payload;
      state.failureKind = "payment";
      state.step = "result";
    },
    /** Checkout said 409 already_registered: nothing failed and retrying cannot help. */
    setAlreadyRegisteredResult(state, action: PayloadAction<string>) {
      state.paymentFailed = true;
      state.failureMessage = action.payload;
      state.failureKind = "already_registered";
      state.step = "result";
    },
    resetCheckoutSession(state) {
      state.checkout = null;
      state.paymentFailed = false;
      state.failureMessage = null;
      state.failureKind = null;
      state.error = null;
      state.pending3dsClientSecret = null;
      state.loadingMsiPlan = false;
    },
  },
  extraReducers: (b) => {
    b.addCase(stageClosed, (s, a) => {
      if (a.payload.scope === "single" && s.open) s.stageClosed = a.payload.replacements;
    });

    b.addCase(fetchPaymentConfig.pending, (s) => {
      s.loadingConfig = true;
    });
    b.addCase(fetchPaymentConfig.fulfilled, (s, a) => {
      s.loadingConfig = false;
      s.paymentConfig = a.payload;
    });
    b.addCase(fetchPaymentConfig.rejected, (s) => {
      s.loadingConfig = false;
      s.paymentConfig = null;
    });

    b.addCase(validateDiscountCode.pending, (s) => {
      s.loadingDiscount = true;
      s.discountError = null;
    });
    b.addCase(validateDiscountCode.fulfilled, (s, a) => {
      s.loadingDiscount = false;
      s.discountPreview = a.payload;
      s.discountCode = a.payload.code;
      if (
        shouldInvalidateCheckoutForDiscount(s.checkout, a.payload, a.payload.code)
      ) {
        s.checkout = null;
        s.pending3dsClientSecret = null;
      }
    });
    b.addCase(validateDiscountCode.rejected, (s, a) => {
      s.loadingDiscount = false;
      s.discountPreview = null;
      s.discountError = a.payload || "Invalid discount code";
    });

    b.addCase(joinEventWaitlist.pending, (s) => {
      s.joiningWaitlist = true;
      s.error = null;
    });
    b.addCase(joinEventWaitlist.fulfilled, (s, a) => {
      s.joiningWaitlist = false;
      s.waitlistJoined = a.payload;
      s.step = "result";
    });
    b.addCase(joinEventWaitlist.rejected, (s, a) => {
      s.joiningWaitlist = false;
      s.error = a.payload || "Waitlist failed";
    });

    b.addCase(createRegistrationCheckout.pending, (s) => {
      s.loadingCheckout = true;
      s.error = null;
    });
    b.addCase(createRegistrationCheckout.fulfilled, (s, a) => {
      s.loadingCheckout = false;
      s.checkout = {
        ...a.payload,
        fieldValues: a.meta.arg.fieldValues,
      };
    });
    b.addCase(createRegistrationCheckout.rejected, (s, a) => {
      s.loadingCheckout = false;
      if (s.stageClosed) return;
      const payload = a.payload;
      s.error =
        typeof payload === "string"
          ? payload
          : payload?.message ?? "Checkout failed";
    });

    b.addCase(applyCheckoutMsiPlan.pending, (s) => {
      s.loadingMsiPlan = true;
      s.error = null;
    });
    b.addCase(applyCheckoutMsiPlan.fulfilled, (s, a) => {
      s.loadingMsiPlan = false;
      s.checkout = {
        ...a.payload,
        fieldValues: s.checkout?.fieldValues ?? a.payload.fieldValues,
      };
    });
    b.addCase(applyCheckoutMsiPlan.rejected, (s, a) => {
      s.loadingMsiPlan = false;
      if (s.stageClosed) return;
      s.error = a.payload || "Could not update installment plan";
    });

    b.addCase(applyCheckoutPaymentMethod.pending, (s) => {
      s.loadingMsiPlan = true;
      s.error = null;
    });
    b.addCase(applyCheckoutPaymentMethod.fulfilled, (s, a) => {
      s.loadingMsiPlan = false;
      s.checkout = {
        ...a.payload,
        fieldValues: s.checkout?.fieldValues ?? a.payload.fieldValues,
      };
    });
    b.addCase(applyCheckoutPaymentMethod.rejected, (s, a) => {
      s.loadingMsiPlan = false;
      if (s.stageClosed) return;
      s.error = a.payload || "Could not change payment method";
    });

    b.addCase(confirmRegistration.pending, (s) => {
      s.loadingConfirm = true;
      s.error = null;
    });
    b.addCase(confirmRegistration.fulfilled, (s, a) => {
      s.loadingConfirm = false;
      s.confirmResult = a.payload;
      s.paymentFailed = !a.payload.success;
      s.failureMessage = a.payload.error || null;
      s.pending3dsClientSecret = null;
      if (a.payload.success) s.pendingCheckout = null;
      s.step = "result";
    });
    b.addCase(confirmRegistration.rejected, (s, a) => {
      s.loadingConfirm = false;
      if (s.stageClosed) return;
      const payload = a.payload;
      if (payload?.requiresAction && payload.clientSecret) {
        s.pending3dsClientSecret = payload.clientSecret;
        s.error = payload.message;
        return;
      }
      s.paymentFailed = true;
      s.failureMessage = payload?.message || "Payment failed";
      s.step = "result";
    });

    b.addCase(resumeRegistrationCheckout.pending, (s) => {
      s.loadingResume = true;
      s.error = null;
    });
    b.addCase(resumeRegistrationCheckout.fulfilled, (s, a) => {
      s.loadingResume = false;
      if (a.payload.status === "complete" && a.payload.registration) {
        s.confirmResult = {
          success: true,
          registration: a.payload.registration,
          confirmationEmail: a.payload.confirmationEmail,
        };
        s.paymentFailed = false;
        s.pendingCheckout = null;
        s.step = "result";
      } else if (a.payload.status === "checkout" && a.payload.checkout) {
        s.checkout = a.payload.checkout;
        if (a.payload.checkout.discountCode) {
          s.discountCode = a.payload.checkout.discountCode;
        }
        s.step = "checkout";
      } else if (a.payload.error) {
        s.error = a.payload.error;
      }
    });
    b.addCase(resumeRegistrationCheckout.rejected, (s, a) => {
      s.loadingResume = false;
      if (s.stageClosed) return;
      s.error = a.payload || "Could not resume checkout";
    });

    b.addCase(fetchPendingCheckout.pending, (s) => {
      s.loadingPendingCheckout = true;
    });
    b.addCase(fetchPendingCheckout.fulfilled, (s, a) => {
      s.loadingPendingCheckout = false;
      s.pendingCheckout = a.payload;
    });
    b.addCase(fetchPendingCheckout.rejected, (s) => {
      s.loadingPendingCheckout = false;
      s.pendingCheckout = null;
    });
  },
});

export const {
  openRegistrationWizard,
  changeRegistrationDistance,
  clearDistancePickerRequest,
  closeRegistrationWizard,
  openRegistrationResult,
  clearPending3ds,
  setWizardStep,
  setWaiverAcceptance,
  setSelectedExtras,
  setExtraFieldAnswers,
  setCheckoutError,
  setDiscountCodeInput,
  clearDiscountPreview,
  syncWizardCategory,
  setPaymentBusy,
  applyStageChange,
  stageClosedWithoutReplacement,
  acceptStageChange,
  setPaymentFailure,
  setAlreadyRegisteredResult,
  resetCheckoutSession,
} = slice.actions;

export default slice.reducer;
