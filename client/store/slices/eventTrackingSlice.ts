import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";
import api from "@/lib/api";
import i18n from "@/i18n";
import type { StaffRole } from "@shared/api";
import type {
  StaffEventTrackingSettings,
  StaffEventTrackingTestRequest,
  StaffEventTrackingTestResponse,
  StaffEventTrackingUpdateRequest,
} from "@shared/eventTracking";

/** Event console › Marketing y seguimiento (organizer trackers). */

function basePath(role: StaffRole, eventId: number): string {
  return role === "admin" ? `/admin/events/${eventId}/tracking` : `/organizer/events/${eventId}/tracking`;
}

const ERROR_KEYS: Record<string, string> = {
  tracking_not_configured: "staffPortal.eventConsole.tracking.errors.notConfigured",
  tracking_test_code_required: "staffPortal.eventConsole.tracking.errors.testCodeRequired",
  invalid_tracking_provider: "staffPortal.eventConsole.tracking.errors.generic",
};

export interface EventTrackingError {
  message: string;
  field?: string;
}

function toError(e: unknown, fallbackKey: string): EventTrackingError {
  const data = (e as { response?: { data?: { error?: string; code?: string; field?: string } } })?.response?.data;
  if (data?.code === "invalid_tracking_id" && data.field) {
    return { message: i18n.t(`staffPortal.eventConsole.tracking.errors.invalid.${data.field}`), field: data.field };
  }
  if (data?.code && ERROR_KEYS[data.code]) return { message: i18n.t(ERROR_KEYS[data.code]) };
  return { message: i18n.t(fallbackKey) };
}

export const fetchEventTracking = createAsyncThunk<
  StaffEventTrackingSettings,
  { eventId: number; role: StaffRole },
  { rejectValue: EventTrackingError }
>("eventTracking/fetch", async ({ eventId, role }, { rejectWithValue }) => {
  try {
    const { data } = await api.get<StaffEventTrackingSettings>(basePath(role, eventId));
    return data;
  } catch (e) {
    return rejectWithValue(toError(e, "staffPortal.eventConsole.tracking.errors.load"));
  }
});

export const saveEventTracking = createAsyncThunk<
  StaffEventTrackingSettings,
  { eventId: number; role: StaffRole; body: StaffEventTrackingUpdateRequest },
  { rejectValue: EventTrackingError }
>("eventTracking/save", async ({ eventId, role, body }, { rejectWithValue }) => {
  try {
    const { data } = await api.put<StaffEventTrackingSettings>(basePath(role, eventId), body);
    return data;
  } catch (e) {
    return rejectWithValue(toError(e, "staffPortal.eventConsole.tracking.errors.save"));
  }
});

export const testEventTracking = createAsyncThunk<
  StaffEventTrackingTestResponse,
  { eventId: number; role: StaffRole; body: StaffEventTrackingTestRequest },
  { rejectValue: EventTrackingError }
>("eventTracking/test", async ({ eventId, role, body }, { rejectWithValue }) => {
  try {
    const { data } = await api.post<StaffEventTrackingTestResponse>(`${basePath(role, eventId)}/test`, body);
    return data;
  } catch (e) {
    return rejectWithValue(toError(e, "staffPortal.eventConsole.tracking.errors.generic"));
  }
});

export const setEventTrackingAdminLock = createAsyncThunk<
  StaffEventTrackingSettings,
  { eventId: number; disabled: boolean; reason?: string | null },
  { rejectValue: EventTrackingError }
>("eventTracking/adminLock", async ({ eventId, disabled, reason }, { rejectWithValue }) => {
  try {
    const { data } = await api.put<StaffEventTrackingSettings>(`/admin/events/${eventId}/tracking/lock`, {
      disabled,
      reason: reason ?? null,
    });
    return data;
  } catch (e) {
    return rejectWithValue(toError(e, "staffPortal.eventConsole.tracking.errors.save"));
  }
});

interface EventTrackingState {
  settings: StaffEventTrackingSettings | null;
  loading: boolean;
  saving: boolean;
  testing: "meta" | "tiktok" | null;
  error: EventTrackingError | null;
  testResult: StaffEventTrackingTestResponse | null;
}

const initialState: EventTrackingState = {
  settings: null,
  loading: false,
  saving: false,
  testing: null,
  error: null,
  testResult: null,
};

const slice = createSlice({
  name: "eventTracking",
  initialState,
  reducers: {
    clearEventTrackingFeedback(s) {
      s.error = null;
      s.testResult = null;
    },
  },
  extraReducers: (b) => {
    b.addCase(fetchEventTracking.pending, (s, a) => {
      s.loading = true;
      s.error = null;
      s.testResult = null;
      if (s.settings && s.settings.eventId !== a.meta.arg.eventId) s.settings = null;
    });
    b.addCase(fetchEventTracking.fulfilled, (s, a) => {
      s.loading = false;
      s.settings = a.payload;
    });
    b.addCase(fetchEventTracking.rejected, (s, a) => {
      s.loading = false;
      s.error = a.payload ?? { message: i18n.t("staffPortal.eventConsole.tracking.errors.load") };
    });
    for (const thunk of [saveEventTracking, setEventTrackingAdminLock]) {
      b.addCase(thunk.pending, (s) => {
        s.saving = true;
        s.error = null;
        s.testResult = null;
      });
      b.addCase(thunk.fulfilled, (s, a) => {
        s.saving = false;
        s.settings = a.payload;
      });
      b.addCase(thunk.rejected, (s, a) => {
        s.saving = false;
        s.error = a.payload ?? { message: i18n.t("staffPortal.eventConsole.tracking.errors.save") };
      });
    }
    b.addCase(testEventTracking.pending, (s, a) => {
      s.testing = a.meta.arg.body.provider;
      s.testResult = null;
      s.error = null;
    });
    b.addCase(testEventTracking.fulfilled, (s, a) => {
      s.testing = null;
      s.testResult = a.payload;
    });
    b.addCase(testEventTracking.rejected, (s, a) => {
      s.testing = null;
      s.error = a.payload ?? { message: i18n.t("staffPortal.eventConsole.tracking.errors.generic") };
    });
  },
});

export const { clearEventTrackingFeedback } = slice.actions;
export default slice.reducer;
