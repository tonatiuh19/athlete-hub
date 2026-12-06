import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";
import api from "@/lib/api";
import type { FeePlan, ProcessorRates } from "@shared/feePlans";
import { V2_2026_PLAN } from "@shared/feePlans";
import type { AdminFeePlan } from "@shared/api";

interface FeePlansState {
  /** Public default plan (pricing page calculator). Falls back to the seeded v2 plan. */
  defaultPlan: FeePlan;
  defaultLoaded: boolean;
  adminPlans: AdminFeePlan[];
  adminLoading: boolean;
  saving: boolean;
  error: string | null;
}

const initialState: FeePlansState = {
  defaultPlan: V2_2026_PLAN,
  defaultLoaded: false,
  adminPlans: [],
  adminLoading: false,
  saving: false,
  error: null,
};

function errorMessage(err: unknown, fallback: string): string {
  const data = (err as { response?: { data?: { error?: string } } })?.response?.data;
  return data?.error ?? fallback;
}

export const fetchDefaultFeePlan = createAsyncThunk<FeePlan | null, void>(
  "feePlans/fetchDefault",
  async () => {
    const { data } = await api.get<{ plan: FeePlan | null }>("/fee-plans/default");
    return data.plan;
  },
  {
    condition: (_, { getState }) => !(getState() as { feePlans: FeePlansState }).feePlans.defaultLoaded,
  },
);

export const fetchAdminFeePlans = createAsyncThunk<AdminFeePlan[], void, { rejectValue: string }>(
  "feePlans/fetchAdmin",
  async (_, { rejectWithValue }) => {
    try {
      const { data } = await api.get<{ plans: AdminFeePlan[] }>("/admin/fee-plans");
      return data.plans;
    } catch (err) {
      return rejectWithValue(errorMessage(err, "Could not load fee plans"));
    }
  },
);

export interface CreateFeePlanInput {
  code: string;
  name: string;
  tribooPercent: number;
  tribooFixedCents: number;
  ivaRate: number;
  processorRates: ProcessorRates;
  supersedesPlanId?: number | null;
  makeDefault?: boolean;
}

export const createFeePlanVersion = createAsyncThunk<FeePlan, CreateFeePlanInput, { rejectValue: string }>(
  "feePlans/create",
  async (input, { rejectWithValue, dispatch }) => {
    try {
      const { data } = await api.post<{ plan: FeePlan }>("/admin/fee-plans", input);
      void dispatch(fetchAdminFeePlans());
      return data.plan;
    } catch (err) {
      return rejectWithValue(errorMessage(err, "Could not create fee plan"));
    }
  },
);

export const setDefaultFeePlan = createAsyncThunk<number, number, { rejectValue: string }>(
  "feePlans/setDefault",
  async (planId, { rejectWithValue, dispatch }) => {
    try {
      await api.post(`/admin/fee-plans/${planId}/default`);
      void dispatch(fetchAdminFeePlans());
      return planId;
    } catch (err) {
      return rejectWithValue(errorMessage(err, "Could not set default plan"));
    }
  },
);

export const archiveFeePlan = createAsyncThunk<number, number, { rejectValue: string }>(
  "feePlans/archive",
  async (planId, { rejectWithValue, dispatch }) => {
    try {
      await api.post(`/admin/fee-plans/${planId}/archive`);
      void dispatch(fetchAdminFeePlans());
      return planId;
    } catch (err) {
      return rejectWithValue(errorMessage(err, "Could not archive plan"));
    }
  },
);

export const assignEventFeePlan = createAsyncThunk<
  { eventId: number; feePlanId: number | null },
  { eventId: number; feePlanId: number | null },
  { rejectValue: string }
>("feePlans/assignEvent", async (input, { rejectWithValue }) => {
  try {
    await api.put(`/admin/events/${input.eventId}/fee-plan`, { feePlanId: input.feePlanId });
    return input;
  } catch (err) {
    return rejectWithValue(errorMessage(err, "Could not assign fee plan"));
  }
});

export const assignOrganizerFeePlan = createAsyncThunk<
  { organizerId: number; feePlanId: number | null },
  { organizerId: number; feePlanId: number | null },
  { rejectValue: string }
>("feePlans/assignOrganizer", async (input, { rejectWithValue }) => {
  try {
    await api.put(`/admin/organizers/${input.organizerId}/fee-plan`, {
      feePlanId: input.feePlanId,
    });
    return input;
  } catch (err) {
    return rejectWithValue(errorMessage(err, "Could not assign fee plan"));
  }
});

const feePlansSlice = createSlice({
  name: "feePlans",
  initialState,
  reducers: {},
  extraReducers: (b) => {
    b.addCase(fetchDefaultFeePlan.fulfilled, (s, a) => {
      s.defaultLoaded = true;
      if (a.payload) s.defaultPlan = a.payload;
    });
    b.addCase(fetchDefaultFeePlan.rejected, (s) => {
      s.defaultLoaded = true;
    });
    b.addCase(fetchAdminFeePlans.pending, (s) => {
      s.adminLoading = true;
      s.error = null;
    });
    b.addCase(fetchAdminFeePlans.fulfilled, (s, a) => {
      s.adminLoading = false;
      s.adminPlans = a.payload;
    });
    b.addCase(fetchAdminFeePlans.rejected, (s, a) => {
      s.adminLoading = false;
      s.error = a.payload ?? "Could not load fee plans";
    });
    for (const thunk of [createFeePlanVersion, setDefaultFeePlan, archiveFeePlan, assignEventFeePlan, assignOrganizerFeePlan]) {
      b.addCase(thunk.pending, (s) => {
        s.saving = true;
        s.error = null;
      });
      b.addCase(thunk.fulfilled, (s) => {
        s.saving = false;
      });
      b.addCase(thunk.rejected, (s, a) => {
        s.saving = false;
        s.error = (a.payload as string | undefined) ?? "Request failed";
      });
    }
  },
});

export default feePlansSlice.reducer;
