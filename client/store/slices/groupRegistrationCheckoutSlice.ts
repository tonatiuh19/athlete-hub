import { createAsyncThunk, createSlice, type PayloadAction } from "@reduxjs/toolkit";
import i18n from "@/i18n";
import { extractApiErrorMessage } from "@/utils/apiError";
import api, { athleteAuthHeaders } from "@/lib/api";
import {
  reportStageClosed,
  stageClosed,
  type StageChange,
  type StageReplacements,
} from "@/store/stageClosed";
import type {
  ConfirmRegistrationReject,
  DiscountValidateResponse,
  EventCategory,
  GroupCheckoutLineItemInput,
  PaymentConfigResponse,
  RegistrationCheckoutResponse,
  RegistrationConfirmResponse,
  WaiverSignatureInput,
} from "@shared/api";

export type GroupWizardStep =
  | "auth"
  | "quantity"
  | "participant"
  | "review"
  | "checkout"
  | "result";

export interface GroupParticipantDraft extends GroupCheckoutLineItemInput {
  category?: EventCategory;
  /** Explicit for Immer draft typing across package boundary */
  managedByPurchaser?: boolean;
}

interface GroupRegistrationCheckoutState {
  open: boolean;
  step: GroupWizardStep;
  eventSlug: string | null;
  simulationToken: string | null;
  participantCount: number;
  includeSelf: boolean;
  currentParticipantIndex: number;
  participants: GroupParticipantDraft[];
  checkout: RegistrationCheckoutResponse | null;
  confirmResult: RegistrationConfirmResponse | null;
  discountCode: string;
  /** Validated code (type/value/scope) — review previews the group discount from it. */
  discountPreview: DiscountValidateResponse | null;
  loadingDiscount: boolean;
  discountError: string | null;
  paymentConfig: PaymentConfigResponse | null;
  paymentFailed: boolean;
  failureMessage: string | null;
  loadingCheckout: boolean;
  loadingConfirm: boolean;
  error: string | null;
  /** Runner the last checkout error is about (server `lineId`) — review offers to fix it. */
  errorLineId: string | null;
  pending3dsClientSecret: string | null;
  /** Same three fields as the single wizard (registrationCheckoutSlice). */
  paymentBusy: boolean;
  stageClosed: StageReplacements | null;
  stageChange: StageChange | null;
}

const initialState: GroupRegistrationCheckoutState = {
  open: false,
  step: "auth",
  eventSlug: null,
  simulationToken: null,
  participantCount: 2,
  includeSelf: true,
  currentParticipantIndex: 0,
  participants: [],
  checkout: null,
  confirmResult: null,
  discountCode: "",
  discountPreview: null,
  loadingDiscount: false,
  discountError: null,
  paymentConfig: null,
  paymentFailed: false,
  failureMessage: null,
  loadingCheckout: false,
  loadingConfirm: false,
  error: null,
  errorLineId: null,
  pending3dsClientSecret: null,
  paymentBusy: false,
  stageClosed: null,
  stageChange: null,
};

const athleteRequest = { headers: athleteAuthHeaders };

/** Validates a code against one participant's category (server is the source of truth at checkout). */
export const validateGroupDiscountCode = createAsyncThunk<
  DiscountValidateResponse,
  { slug: string; code: string; categoryId: number },
  { rejectValue: string }
>("groupRegistration/validateDiscount", async (payload, { getState, rejectWithValue }) => {
  try {
    const simulationToken = (getState() as { groupRegistration: { simulationToken: string | null } })
      .groupRegistration.simulationToken;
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

/** Runner-level checkout errors (server `code` → i18n key with `{{name}}`). */
const GROUP_PARTICIPANT_ERROR_KEYS: Record<string, string> = {
  guest_email_is_purchaser: "groupRegistration.errors.guestEmailIsPurchaser",
  guest_email_belongs_to_other_person: "groupRegistration.errors.guestEmailBelongsToOtherPerson",
  guest_email_unavailable: "groupRegistration.errors.guestEmailUnavailable",
  guest_email_required: "groupRegistration.errors.guestEmailRequired",
  participant_already_registered: "groupRegistration.errors.participantAlreadyRegistered",
};

/** Server code: the idempotency key was already spent on a paid order. */
export const CHECKOUT_ALREADY_PAID = "checkout_already_paid";

export const createGroupRegistrationCheckout = createAsyncThunk<
  RegistrationCheckoutResponse,
  {
    slug: string;
    lineItems: GroupCheckoutLineItemInput[];
    idempotencyKey: string;
    discountCode?: string;
    simulationToken?: string | null;
  },
  { rejectValue: string | { code?: string; message: string; lineId?: string } }
>("groupRegistration/createCheckout", async (payload, { dispatch, rejectWithValue }) => {
  const post = (idempotencyKey: string) =>
    api.post<RegistrationCheckoutResponse>(
      `/events/${payload.slug}/register/checkout`,
      {
        lineItems: payload.lineItems,
        fieldValues: {},
        idempotencyKey,
        discountCode: payload.discountCode,
        simulationToken: payload.simulationToken || undefined,
      },
      athleteRequest,
    );
  try {
    try {
      const { data } = await post(payload.idempotencyKey);
      return data;
    } catch (first: unknown) {
      // The checkout ID belongs to a purchase that was already paid (buyer starting another
      // group without reloading): start a fresh checkout once instead of failing.
      const code = (first as { response?: { data?: { code?: string } } })?.response?.data?.code;
      if (code !== CHECKOUT_ALREADY_PAID) throw first;
      const { data } = await post(crypto.randomUUID());
      return data;
    }
  } catch (e: unknown) {
    reportStageClosed(dispatch, "group", e);
    const err = e as {
      response?: {
        status?: number;
        data?: {
          error?: string;
          code?: string;
          category?: string;
          participant?: string;
          lineId?: string;
        };
      };
    };
    const code = err?.response?.data?.code;
    const category = err?.response?.data?.category;
    const participant = err?.response?.data?.participant;
    const identityKey = code ? GROUP_PARTICIPANT_ERROR_KEYS[code] : undefined;
    // Name the category: a group can mix several, so "this category" is ambiguous.
    const message =
      category && (code === "waitlist_available" || code === "category_sold_out")
        ? i18n.t("groupRegistration.categorySoldOut", { category })
        : identityKey && participant
          ? i18n.t(identityKey, { name: participant })
          : extractApiErrorMessage(e, i18n.t("registrationWizard.checkout.genericError"));
    return rejectWithValue({ code, message, lineId: err?.response?.data?.lineId });
  }
});

/** v2: reprice the pending group order for card / OXXO / SPEI (Stripe rail). */
export const applyGroupCheckoutPaymentMethod = createAsyncThunk<
  RegistrationCheckoutResponse,
  { slug: string; paymentPublicUuid: string; paymentMethod: "card" | "oxxo" | "spei" },
  { rejectValue: string }
>("groupRegistration/applyPaymentMethod", async (payload, { dispatch, rejectWithValue }) => {
  try {
    const { data } = await api.post<RegistrationCheckoutResponse>(
      `/events/${payload.slug}/register/checkout/payment-method`,
      { paymentPublicUuid: payload.paymentPublicUuid, paymentMethod: payload.paymentMethod },
      athleteRequest,
    );
    return data;
  } catch (e: unknown) {
    reportStageClosed(dispatch, "group", e);
    return rejectWithValue(
      extractApiErrorMessage(e, i18n.t("registrationWizard.checkout.genericError")),
    );
  }
});

/** Buyer pressed Pay: the server checks every price stage is still open before Stripe charges. */
export const startGroupCheckoutPayment = createAsyncThunk<
  void,
  { slug: string; paymentPublicUuid: string },
  { rejectValue: string }
>("groupRegistration/startPayment", async (payload, { dispatch, rejectWithValue }) => {
  try {
    await api.post(
      `/events/${payload.slug}/register/checkout/pay-start`,
      { paymentPublicUuid: payload.paymentPublicUuid },
      athleteRequest,
    );
  } catch (e: unknown) {
    reportStageClosed(dispatch, "group", e);
    return rejectWithValue(
      extractApiErrorMessage(e, i18n.t("registrationWizard.stageChange.checkFailed")),
    );
  }
});

/** OXXO voucher / SPEI CLABE issued for the group order — holds every spot in it. */
export const reportGroupAsyncPaymentIssued = createAsyncThunk<
  { held: boolean },
  { slug: string; paymentPublicUuid: string },
  { rejectValue: string }
>("groupRegistration/reportAsyncIssued", async (payload, { rejectWithValue }) => {
  try {
    const { data } = await api.post<{ held: boolean }>(
      `/events/${payload.slug}/register/checkout/async-issued`,
      { paymentPublicUuid: payload.paymentPublicUuid },
      athleteRequest,
    );
    return data;
  } catch (e: unknown) {
    return rejectWithValue(extractApiErrorMessage(e, "Could not reserve spots"));
  }
});

export const confirmGroupRegistration = createAsyncThunk<
  RegistrationConfirmResponse,
  {
    slug: string;
    paymentPublicUuid: string;
    paymentIntentId?: string;
    paymentMethodId?: string;
  },
  { rejectValue: ConfirmRegistrationReject }
>("groupRegistration/confirm", async (payload, { dispatch, rejectWithValue }) => {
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
    reportStageClosed(dispatch, "group", e);
    const err = e as { response?: { data?: ConfirmRegistrationReject } };
    return rejectWithValue(
      err?.response?.data ?? { message: "Confirmation failed" },
    );
  }
});

const slice = createSlice({
  name: "groupRegistration",
  initialState,
  reducers: {
    openGroupRegistrationWizard(
      state,
      action: PayloadAction<{ slug: string; simulationToken?: string | null }>,
    ) {
      Object.assign(state, initialState);
      state.open = true;
      state.eventSlug = action.payload.slug;
      state.simulationToken = action.payload.simulationToken ?? null;
      state.step = "auth";
    },
    closeGroupRegistrationWizard(state) {
      Object.assign(state, initialState);
    },
    setGroupWizardStep(state, action: PayloadAction<GroupWizardStep>) {
      state.step = action.payload;
      state.error = null;
      state.errorLineId = null;
    },
    setGroupParticipantCount(state, action: PayloadAction<number>) {
      state.participantCount = Math.max(1, Math.min(20, action.payload));
    },
    setGroupIncludeSelf(state, action: PayloadAction<boolean>) {
      state.includeSelf = action.payload;
    },
    initGroupParticipants(state) {
      const count = state.participantCount;
      const drafts: GroupParticipantDraft[] = [];
      for (let i = 0; i < count; i++) {
        const isSelf = state.includeSelf && i === 0;
        // Keep what was already entered when coming back to change the count.
        const existing = state.participants[i];
        if (existing && (existing.participantType === "self") === isSelf) {
          drafts.push(existing);
          continue;
        }
        drafts.push({
          lineId: crypto.randomUUID(),
          participantType: isSelf ? "self" : "guest",
          categoryId: 0,
          fieldValues: {},
          selectedExtras: [],
          extraFieldAnswers: [],
        });
      }
      state.participants = drafts;
      state.currentParticipantIndex = 0;
    },
    setCurrentParticipantIndex(state, action: PayloadAction<number>) {
      state.currentParticipantIndex = action.payload;
    },
    updateCurrentParticipant(
      state,
      action: PayloadAction<Partial<GroupParticipantDraft>>,
    ) {
      const idx = state.currentParticipantIndex;
      if (!state.participants[idx]) return;
      state.participants[idx] = { ...state.participants[idx], ...action.payload };
      state.checkout = null;
    },
    setGroupDiscountCode(state, action: PayloadAction<string>) {
      state.discountCode = action.payload;
      state.checkout = null;
      state.discountPreview = null;
      state.discountError = null;
    },
    setGroupWaiverForCurrent(
      state,
      action: PayloadAction<WaiverSignatureInput[]>,
    ) {
      const idx = state.currentParticipantIndex;
      if (state.participants[idx]) {
        state.participants[idx].waiverSignatures = action.payload;
      }
    },
    setGroupPaymentBusy(state, action: PayloadAction<boolean>) {
      state.paymentBusy = action.payload;
    },
    /** Move every affected runner to the stage on sale now and go back to the review. */
    applyGroupStageChange(
      state,
      action: PayloadAction<{
        rows: StageChange["rows"];
        participants: GroupParticipantDraft[];
        /** Runner who must sign a waiver that only the new stage has, if any. */
        unsignedIndex: number;
      }>,
    ) {
      state.stageClosed = null;
      state.stageChange = { rows: action.payload.rows, accepted: false };
      state.participants = action.payload.participants;
      state.checkout = null;
      state.discountPreview = null;
      state.discountError = null;
      state.paymentFailed = false;
      state.failureMessage = null;
      state.pending3dsClientSecret = null;
      state.error = null;
      state.errorLineId = null;
      if (action.payload.unsignedIndex >= 0) {
        state.currentParticipantIndex = action.payload.unsignedIndex;
        state.step = "participant";
      } else if (state.step === "checkout" || state.step === "result") {
        state.step = "review";
      }
    },
    groupStageClosedWithoutReplacement(state, action: PayloadAction<string>) {
      state.stageClosed = null;
      state.checkout = null;
      state.pending3dsClientSecret = null;
      if (state.step === "checkout") state.step = "review";
      state.error = action.payload;
    },
    acceptGroupStageChange(state) {
      if (state.stageChange) state.stageChange.accepted = true;
    },
    setGroupCheckoutError(state, action: PayloadAction<string | null>) {
      state.error = action.payload;
    },
    clearGroupPending3ds(state) {
      state.pending3dsClientSecret = null;
    },
  },
  extraReducers: (b) => {
    b.addCase(stageClosed, (s, a) => {
      if (a.payload.scope === "group" && s.open) s.stageClosed = a.payload.replacements;
    });
    b.addCase(validateGroupDiscountCode.pending, (s) => {
      s.loadingDiscount = true;
      s.discountError = null;
    });
    b.addCase(validateGroupDiscountCode.fulfilled, (s, a) => {
      s.loadingDiscount = false;
      s.discountPreview = a.payload;
    });
    b.addCase(validateGroupDiscountCode.rejected, (s, a) => {
      s.loadingDiscount = false;
      s.discountPreview = null;
      s.discountError = a.payload ?? "Invalid discount code";
    });
    b.addCase(applyGroupCheckoutPaymentMethod.pending, (s) => {
      s.loadingCheckout = true;
      s.error = null;
      s.errorLineId = null;
    });
    b.addCase(applyGroupCheckoutPaymentMethod.fulfilled, (s, a) => {
      s.loadingCheckout = false;
      s.checkout = { ...s.checkout, ...a.payload };
    });
    b.addCase(applyGroupCheckoutPaymentMethod.rejected, (s, a) => {
      s.loadingCheckout = false;
      if (s.stageClosed) return;
      s.error = a.payload ?? "Could not change payment method";
    });
    b.addCase(createGroupRegistrationCheckout.pending, (s) => {
      s.loadingCheckout = true;
      s.error = null;
      s.errorLineId = null;
    });
    b.addCase(createGroupRegistrationCheckout.fulfilled, (s, a) => {
      s.loadingCheckout = false;
      s.checkout = a.payload;
      s.step = "checkout";
    });
    b.addCase(createGroupRegistrationCheckout.rejected, (s, a) => {
      s.loadingCheckout = false;
      if (s.stageClosed) return;
      const p = a.payload;
      s.error = typeof p === "string" ? p : p?.message ?? "Checkout failed";
      s.errorLineId = typeof p === "object" && p?.lineId ? p.lineId : null;
    });
    b.addCase(confirmGroupRegistration.pending, (s) => {
      s.loadingConfirm = true;
      s.error = null;
    });
    b.addCase(confirmGroupRegistration.fulfilled, (s, a) => {
      s.loadingConfirm = false;
      s.confirmResult = a.payload;
      s.step = "result";
      s.paymentFailed = !a.payload.success;
      s.failureMessage = a.payload.error ?? null;
      s.pending3dsClientSecret = a.payload.requiresAction
        ? a.payload.clientSecret ?? null
        : null;
    });
    b.addCase(confirmGroupRegistration.rejected, (s, a) => {
      s.loadingConfirm = false;
      if (s.stageClosed) return;
      const p = a.payload;
      s.paymentFailed = true;
      s.failureMessage = p?.message ?? "Payment failed";
      if (p?.requiresAction && p.clientSecret) {
        s.pending3dsClientSecret = p.clientSecret;
      }
    });
  },
});

export const {
  openGroupRegistrationWizard,
  closeGroupRegistrationWizard,
  setGroupWizardStep,
  setGroupParticipantCount,
  setGroupIncludeSelf,
  initGroupParticipants,
  setCurrentParticipantIndex,
  updateCurrentParticipant,
  setGroupDiscountCode,
  setGroupWaiverForCurrent,
  setGroupPaymentBusy,
  applyGroupStageChange,
  groupStageClosedWithoutReplacement,
  acceptGroupStageChange,
  setGroupCheckoutError,
  clearGroupPending3ds,
} = slice.actions;

export default slice.reducer;

/**
 * Code sent to checkout: only one the buyer applied (validated). Text left in the field
 * without pressing Apply — or that failed validation — is ignored, same as the single wizard.
 */
export const selectGroupAppliedDiscountCode = (s: {
  groupRegistration: GroupRegistrationCheckoutState;
}): string | undefined => s.groupRegistration.discountPreview?.code || undefined;
