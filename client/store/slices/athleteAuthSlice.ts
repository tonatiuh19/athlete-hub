import { createAsyncThunk, createSlice, type PayloadAction } from "@reduxjs/toolkit";
import api, { athleteAuthHeaders, getAthleteToken, setAthleteToken } from "@/lib/api";
import { normalizeLocale } from "@shared/i18n";
import { normalizeTheme } from "@shared/theme";
import { explicitAthleteTheme, explicitRealmLocale } from "@shared/preferences";
import type {
  AthleteAuthSessionResponse,
  AthleteCheckEmailResponse,
  AthleteOtpSentResponse,
  AthleteProfileUpdateRequest,
  AthleteUser,
} from "@shared/api";
import { mapAthleteApiRow } from "@shared/api";
import type { EligibilityConflict } from "@shared/categoryEligibility";
import i18n from "@/i18n";

import { extractApiErrorMessage } from "@/utils/apiError";

function athleteAuthRejectMessage(e: unknown, fallback: string): string {
  const err = e as {
    response?: {
      data?: { error?: string; code?: string; retryAfterSec?: number };
    };
  };
  const data = err?.response?.data;
  if (data?.code === "rate_limited") {
    return i18n.t("auth.rateLimited", {
      seconds: data.retryAfterSec ?? 60,
    });
  }
  if (data?.code === "otp_required") {
    return data.error
      ? extractApiErrorMessage(e, fallback)
      : i18n.t("auth.athlete.otpRequiredLegacy");
  }
  return extractApiErrorMessage(e, fallback);
}

/** Only send locale when user/browser preference is already cached — else Accept-Language. */
function authLocaleBody(): { locale?: string } {
  const locale = explicitRealmLocale("athlete");
  return locale ? { locale } : {};
}

/** Send stored theme on register/Clerk so new accounts inherit guest preference. */
function authThemeBody(): { theme?: string } {
  const theme = explicitAthleteTheme();
  return theme ? { theme } : {};
}

interface AthleteAuthState {
  /** Set when PATCH /athlete/me was blocked: gender/DOB change breaks an active registration */
  profileEligibilityConflicts: EligibilityConflict[] | null;
  user: AthleteUser | null;
  token: string | null;
  loading: boolean;
  updatingProfile: boolean;
  uploadingAvatar: boolean;
  checkingEmail: boolean;
  signingIn: boolean;
  registering: boolean;
  requestingOtp: boolean;
  verifyingOtp: boolean;
  otpSentTo: string | null;
  resettingPassword: boolean;
  syncingClerk: boolean;
  error: string | null;
  passwordResetSent: boolean;
  /** An athlete API call returned 401 mid-flow — the expired-session modal is open. */
  sessionExpired: boolean;
}

const initialState: AthleteAuthState = {
  profileEligibilityConflicts: null,
  user: null,
  token: getAthleteToken(),
  loading: false,
  updatingProfile: false,
  uploadingAvatar: false,
  checkingEmail: false,
  signingIn: false,
  registering: false,
  requestingOtp: false,
  verifyingOtp: false,
  otpSentTo: null,
  resettingPassword: false,
  syncingClerk: false,
  sessionExpired: false,
  error: null,
  passwordResetSent: false,
};

const athleteRequest = { headers: athleteAuthHeaders };

export const checkAthleteEmail = createAsyncThunk<
  { exists: boolean; hasPassword: boolean; hasSocialLogin: boolean },
  { email: string },
  { rejectValue: string }
>("athleteAuth/checkEmail", async (payload, { rejectWithValue }) => {
  try {
    const { data } = await api.post<AthleteCheckEmailResponse>(
      "/auth/athlete/check-email",
      { email: payload.email.trim().toLowerCase() },
    );
    return {
      exists: data.exists,
      hasPassword: data.hasPassword ?? false,
      hasSocialLogin: data.hasSocialLogin ?? false,
    };
  } catch (e: unknown) {
    const err = e as { response?: { data?: { error?: string } } };
    return rejectWithValue(athleteAuthRejectMessage(e, "Could not verify email"));
  }
});

export const requestAthleteOtp = createAsyncThunk<
  AthleteOtpSentResponse,
  { email: string },
  { rejectValue: string }
>("athleteAuth/requestOtp", async (payload, { rejectWithValue }) => {
  try {
    const { data } = await api.post<AthleteOtpSentResponse>(
      "/auth/athlete/request-otp",
      {
        email: payload.email.trim().toLowerCase(),
        ...authLocaleBody(),
      },
    );
    return data;
  } catch (e: unknown) {
    return rejectWithValue(
      athleteAuthRejectMessage(e, "Could not send verification code"),
    );
  }
});

export const verifyAthleteOtp = createAsyncThunk<
  AthleteAuthSessionResponse,
  { email: string; code: string },
  { rejectValue: string }
>("athleteAuth/verifyOtp", async (payload, { rejectWithValue }) => {
  try {
    const { data } = await api.post<AthleteAuthSessionResponse>(
      "/auth/athlete/verify-otp",
      {
        email: payload.email.trim().toLowerCase(),
        code: payload.code.trim(),
        ...authLocaleBody(),
      },
    );
    setAthleteToken(data.token);
    return data;
  } catch (e: unknown) {
    return rejectWithValue(
      athleteAuthRejectMessage(e, "Invalid or expired code"),
    );
  }
});

export const loginAthlete = createAsyncThunk<
  AthleteAuthSessionResponse,
  { email: string; password: string },
  { rejectValue: string }
>("athleteAuth/login", async (payload, { rejectWithValue }) => {
  try {
    const { data } = await api.post<AthleteAuthSessionResponse>("/auth/athlete/login", {
      email: payload.email.trim().toLowerCase(),
      password: payload.password,
      ...authLocaleBody(),
    });
    setAthleteToken(data.token);
    return data;
  } catch (e: unknown) {
    const err = e as {
      response?: { data?: { error?: string; code?: string } };
    };
    return rejectWithValue(athleteAuthRejectMessage(e, "Invalid email or password"));
  }
});

export const registerAthlete = createAsyncThunk<
  AthleteAuthSessionResponse | AthleteOtpSentResponse,
  {
    email: string;
    firstName: string;
    lastName: string;
    password?: string;
    dateOfBirth: string;
    gender?: string | null;
  },
  { rejectValue: string }
>("athleteAuth/register", async (payload, { rejectWithValue }) => {
  try {
    const { data } = await api.post<
      AthleteAuthSessionResponse | AthleteOtpSentResponse
    >("/auth/athlete/register", {
      email: payload.email.trim().toLowerCase(),
      firstName: payload.firstName.trim(),
      lastName: payload.lastName.trim(),
      ...(payload.password ? { password: payload.password } : {}),
      dateOfBirth: payload.dateOfBirth,
      gender: payload.gender || null,
      ...authLocaleBody(),
      ...authThemeBody(),
    });
    if ("token" in data && data.token) {
      setAthleteToken(data.token);
    }
    return data;
  } catch (e: unknown) {
    const err = e as { response?: { data?: { error?: string } } };
    return rejectWithValue(athleteAuthRejectMessage(e, "Could not create account"));
  }
});

export const forgotAthletePassword = createAsyncThunk<
  void,
  { email: string },
  { rejectValue: string }
>("athleteAuth/forgotPassword", async (payload, { rejectWithValue }) => {
  try {
    await api.post("/auth/athlete/forgot-password", {
      email: payload.email.trim().toLowerCase(),
      ...authLocaleBody(),
    });
  } catch (e: unknown) {
    const err = e as { response?: { data?: { error?: string } } };
    return rejectWithValue(athleteAuthRejectMessage(e, "Could not send reset email"));
  }
});

export const resetAthletePassword = createAsyncThunk<
  AthleteAuthSessionResponse,
  { email: string; code: string; password: string },
  { rejectValue: string }
>("athleteAuth/resetPassword", async (payload, { rejectWithValue }) => {
  try {
    const { data } = await api.post<AthleteAuthSessionResponse>(
      "/auth/athlete/reset-password",
      payload,
    );
    if (data.token) setAthleteToken(data.token);
    return data;
  } catch (e: unknown) {
    const err = e as { response?: { data?: { error?: string } } };
    return rejectWithValue(athleteAuthRejectMessage(e, "Invalid or expired reset code"));
  }
});

export const syncAthleteClerk = createAsyncThunk<
  AthleteAuthSessionResponse,
  { sessionToken: string },
  { rejectValue: string }
>("athleteAuth/syncClerk", async ({ sessionToken }, { rejectWithValue }) => {
  try {
    const { data } = await api.post<AthleteAuthSessionResponse>("/auth/clerk/athlete", {
      sessionToken,
      ...authLocaleBody(),
      ...authThemeBody(),
    });
    setAthleteToken(data.token);
    return data;
  } catch (e: unknown) {
    const err = e as { response?: { data?: { error?: string } } };
    return rejectWithValue(
      err?.response?.data?.error || "Could not complete social sign-in",
    );
  }
});

export const fetchAthleteMe = createAsyncThunk<{ athlete: AthleteUser }>(
  "athleteAuth/me",
  async () => {
    const { data } = await api.get("/athlete/me", athleteRequest);
    return {
      athlete: mapAthleteApiRow(data.athlete as Record<string, unknown>),
    };
  },
);

export const updateAthleteProfile = createAsyncThunk<
  { athlete: AthleteUser },
  AthleteProfileUpdateRequest,
  { rejectValue: string }
>("athleteAuth/updateProfile", async (payload, { dispatch, rejectWithValue }) => {
  try {
    const { data } = await api.patch("/athlete/me", payload, athleteRequest);
    return {
      athlete: mapAthleteApiRow(data.athlete as Record<string, unknown>),
    };
  } catch (e: unknown) {
    const err = e as {
      response?: { data?: { error?: string; code?: string; conflicts?: EligibilityConflict[] } };
    };
    const data = err?.response?.data;
    if (data?.code === "profile_change_breaks_eligibility" && data.conflicts?.length) {
      // Localized client-side: names the event + category and the rule that would break.
      dispatch(setProfileEligibilityConflicts(data.conflicts));
      return rejectWithValue(profileEligibilityConflictMessage(data.conflicts[0]));
    }
    return rejectWithValue(data?.error || "Could not update profile");
  }
});

export function profileEligibilityConflictMessage(conflict: EligibilityConflict): string {
  const rule =
    conflict.reason === "gender" && (conflict.gender_restriction === "female" || conflict.gender_restriction === "male")
      ? i18n.t(`athletePortal.profile.eligibilityRule.${conflict.gender_restriction}Only`)
      : conflict.min_age != null && conflict.max_age != null
        ? i18n.t("athletePortal.profile.eligibilityRule.ageRange", { min: conflict.min_age, max: conflict.max_age })
        : conflict.min_age != null
          ? i18n.t("athletePortal.profile.eligibilityRule.ageMin", { min: conflict.min_age })
          : conflict.max_age != null
            ? i18n.t("athletePortal.profile.eligibilityRule.ageMax", { max: conflict.max_age })
            : i18n.t("athletePortal.profile.eligibilityRule.generic");
  return i18n.t("athletePortal.profile.eligibilityConflict", {
    event: conflict.event_title,
    category: conflict.category_name,
    rule,
  });
}

export const updateAthleteLanguage = createAsyncThunk<
  { preferred_language: string },
  string,
  { rejectValue: string }
>("athleteAuth/updateLanguage", async (locale, { rejectWithValue }) => {
  try {
    const { data } = await api.patch("/athlete/preferences", {
      preferred_language: normalizeLocale(locale),
    }, athleteRequest);
    return data;
  } catch (e: unknown) {
    const err = e as { response?: { data?: { error?: string } } };
    return rejectWithValue(err?.response?.data?.error || "Error");
  }
});

export const updateAthleteTheme = createAsyncThunk<
  { preferred_theme: string },
  string,
  { rejectValue: string }
>("athleteAuth/updateTheme", async (theme, { rejectWithValue }) => {
  try {
    const { data } = await api.patch(
      "/athlete/preferences",
      { preferred_theme: normalizeTheme(theme) },
      athleteRequest,
    );
    return data;
  } catch (e: unknown) {
    const err = e as { response?: { data?: { error?: string } } };
    return rejectWithValue(err?.response?.data?.error || "Error");
  }
});

export const uploadAthleteAvatar = createAsyncThunk<
  { avatar_url: string },
  { image: string },
  { rejectValue: string }
>("athleteAuth/uploadAvatar", async (payload, { rejectWithValue }) => {
  try {
    const { data } = await api.post("/athlete/avatar", payload, athleteRequest);
    return { avatar_url: data.avatar_url as string };
  } catch (e: unknown) {
    const err = e as { response?: { data?: { error?: string } } };
    return rejectWithValue(
      err?.response?.data?.error || "Could not upload avatar",
    );
  }
});

export const removeAthleteAvatar = createAsyncThunk<
  void,
  void,
  { rejectValue: string }
>("athleteAuth/removeAvatar", async (_, { rejectWithValue }) => {
  try {
    await api.delete("/athlete/avatar", athleteRequest);
  } catch (e: unknown) {
    const err = e as { response?: { data?: { error?: string } } };
    return rejectWithValue(
      err?.response?.data?.error || "Could not remove avatar",
    );
  }
});

export const athleteLogout = createAsyncThunk("athleteAuth/logout", async () => {
  try {
    await api.post("/auth/logout", {}, { headers: athleteAuthHeaders });
  } catch {
    /* ignore */
  }
  setAthleteToken(null);
});

const slice = createSlice({
  name: "athleteAuth",
  initialState,
  reducers: {
    /** Token rejected mid-flow: drop it, keep every other slice (wizard, checkout) intact. */
    athleteSessionExpired(state) {
      // Keep `user`: portal pages stay mounted under the modal and may read it.
      state.token = null;
      state.sessionExpired = true;
    },
    clearAthleteSessionExpired(state) {
      state.sessionExpired = false;
      if (!state.token) state.user = null;
    },
    clearAthleteError(state) {
      state.error = null;
    },
    setProfileEligibilityConflicts(state, action: PayloadAction<EligibilityConflict[] | null>) {
      state.profileEligibilityConflicts = action.payload;
    },
    clearPasswordResetSent(state) {
      state.passwordResetSent = false;
    },
    setAthleteUserLocal(state, action: PayloadAction<AthleteUser | null>) {
      state.user = action.payload;
    },
    setAthletePreferredTheme(state, action: PayloadAction<string>) {
      if (state.user) {
        state.user.preferredTheme = normalizeTheme(action.payload);
      }
    },
    /** Optimistic / cross-tab language update (PreferencesSync applies it to i18n). */
    setAthletePreferredLanguage(state, action: PayloadAction<string>) {
      if (state.user) {
        state.user.preferredLanguage = normalizeLocale(action.payload);
      }
    },
  },
  extraReducers: (b) => {
    b.addCase(checkAthleteEmail.pending, (s) => {
      s.checkingEmail = true;
      s.error = null;
    });
    b.addCase(checkAthleteEmail.fulfilled, (s) => {
      s.checkingEmail = false;
    });
    b.addCase(checkAthleteEmail.rejected, (s, a) => {
      s.checkingEmail = false;
      s.error = a.payload || "Error";
    });

    b.addCase(loginAthlete.pending, (s) => {
      s.signingIn = true;
      s.error = null;
    });
    b.addCase(loginAthlete.fulfilled, (s, a) => {
      s.signingIn = false;
      s.token = a.payload.token;
      s.user = a.payload.athlete;
    });
    b.addCase(loginAthlete.rejected, (s, a) => {
      s.signingIn = false;
      s.error = a.payload || "Error";
    });

    b.addCase(requestAthleteOtp.pending, (s) => {
      s.requestingOtp = true;
      s.error = null;
    });
    b.addCase(requestAthleteOtp.fulfilled, (s, a) => {
      s.requestingOtp = false;
      s.otpSentTo = a.payload.email;
    });
    b.addCase(requestAthleteOtp.rejected, (s, a) => {
      s.requestingOtp = false;
      s.error = a.payload || "Error";
    });

    b.addCase(verifyAthleteOtp.pending, (s) => {
      s.verifyingOtp = true;
      s.error = null;
    });
    b.addCase(verifyAthleteOtp.fulfilled, (s, a) => {
      s.verifyingOtp = false;
      s.token = a.payload.token;
      s.user = a.payload.athlete;
      s.otpSentTo = null;
    });
    b.addCase(verifyAthleteOtp.rejected, (s, a) => {
      s.verifyingOtp = false;
      s.error = a.payload || "Error";
    });

    b.addCase(registerAthlete.pending, (s) => {
      s.registering = true;
      s.error = null;
    });
    b.addCase(registerAthlete.fulfilled, (s, a) => {
      s.registering = false;
      if ("token" in a.payload && a.payload.token) {
        s.token = a.payload.token;
        s.user = a.payload.athlete;
      } else if ("email" in a.payload) {
        s.otpSentTo = a.payload.email;
      }
    });
    b.addCase(registerAthlete.rejected, (s, a) => {
      s.registering = false;
      s.error = a.payload || "Error";
    });

    b.addCase(forgotAthletePassword.pending, (s) => {
      s.resettingPassword = true;
      s.error = null;
      s.passwordResetSent = false;
    });
    b.addCase(forgotAthletePassword.fulfilled, (s) => {
      s.resettingPassword = false;
      s.passwordResetSent = true;
    });
    b.addCase(forgotAthletePassword.rejected, (s, a) => {
      s.resettingPassword = false;
      s.error = a.payload || "Error";
    });

    b.addCase(resetAthletePassword.pending, (s) => {
      s.registering = true;
      s.error = null;
    });
    b.addCase(resetAthletePassword.fulfilled, (s, a) => {
      s.registering = false;
      if (a.payload.token) {
        s.token = a.payload.token;
        s.user = a.payload.athlete;
      }
    });
    b.addCase(resetAthletePassword.rejected, (s, a) => {
      s.registering = false;
      s.error = a.payload || "Error";
    });

    b.addCase(syncAthleteClerk.pending, (s) => {
      s.syncingClerk = true;
      s.error = null;
    });
    b.addCase(syncAthleteClerk.fulfilled, (s, a) => {
      s.syncingClerk = false;
      s.token = a.payload.token;
      s.user = a.payload.athlete;
    });
    b.addCase(syncAthleteClerk.rejected, (s, a) => {
      s.syncingClerk = false;
      s.error = a.payload || "Error";
    });

    b.addCase(fetchAthleteMe.pending, (s) => {
      s.loading = true;
    });
    b.addCase(fetchAthleteMe.fulfilled, (s, a) => {
      s.loading = false;
      s.user = a.payload.athlete;
    });
    b.addCase(fetchAthleteMe.rejected, (s) => {
      s.loading = false;
      s.token = null;
      s.user = null;
      setAthleteToken(null);
    });

    b.addCase(updateAthleteProfile.pending, (s) => {
      s.updatingProfile = true;
      s.error = null;
      s.profileEligibilityConflicts = null;
    });
    b.addCase(updateAthleteProfile.fulfilled, (s, a) => {
      s.updatingProfile = false;
      s.user = a.payload.athlete;
    });
    b.addCase(updateAthleteProfile.rejected, (s, a) => {
      s.updatingProfile = false;
      s.error = a.payload || "Error";
    });

    b.addCase(updateAthleteLanguage.fulfilled, (s, a) => {
      if (s.user) {
        s.user.preferredLanguage = a.payload.preferred_language;
      }
    });

    b.addCase(updateAthleteTheme.fulfilled, (s, a) => {
      if (s.user) {
        s.user.preferredTheme = a.payload.preferred_theme;
      }
    });

    b.addCase(uploadAthleteAvatar.pending, (s) => {
      s.uploadingAvatar = true;
      s.error = null;
    });
    b.addCase(uploadAthleteAvatar.fulfilled, (s, a) => {
      s.uploadingAvatar = false;
      if (s.user) {
        s.user.avatarUrl = a.payload.avatar_url;
      }
    });
    b.addCase(uploadAthleteAvatar.rejected, (s, a) => {
      s.uploadingAvatar = false;
      s.error = a.payload || "Error";
    });

    b.addCase(removeAthleteAvatar.pending, (s) => {
      s.uploadingAvatar = true;
      s.error = null;
    });
    b.addCase(removeAthleteAvatar.fulfilled, (s) => {
      s.uploadingAvatar = false;
      if (s.user) {
        s.user.avatarUrl = undefined;
      }
    });
    b.addCase(removeAthleteAvatar.rejected, (s, a) => {
      s.uploadingAvatar = false;
      s.error = a.payload || "Error";
    });

    b.addCase(athleteLogout.fulfilled, (s) => {
      s.token = null;
      s.user = null;
    });
  },
});

export const { athleteSessionExpired, clearAthleteSessionExpired, clearAthleteError, setProfileEligibilityConflicts, clearPasswordResetSent, setAthleteUserLocal, setAthletePreferredTheme,
  setAthletePreferredLanguage } =
  slice.actions;
export default slice.reducer;
