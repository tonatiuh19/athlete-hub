import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";
import api from "@/lib/api";
import type { StaffRole } from "@shared/api";
import type { EventInsights } from "@shared/eventInsights";
import type { TrackEventVisitRequest } from "@shared/eventVisits";

/** Event console › Estadísticas, plus the public page's anonymous visit counter. */

export const fetchEventInsights = createAsyncThunk<
  EventInsights,
  { eventId: number; role: StaffRole; group: string | null },
  { rejectValue: "forbidden" | "failed" }
>("eventInsights/fetch", async ({ eventId, role, group }, { rejectWithValue }) => {
  try {
    const realm = role === "admin" ? "admin" : "organizer";
    const { data } = await api.get<EventInsights>(`/${realm}/events/${eventId}/insights`, {
      params: group ? { group } : undefined,
    });
    return data;
  } catch (e) {
    const status = (e as { response?: { status?: number } })?.response?.status;
    return rejectWithValue(status === 403 ? "forbidden" : "failed");
  }
});

/** Best effort: a failed count never reaches the visitor. */
export const recordEventVisit = createAsyncThunk<void, { slug: string } & TrackEventVisitRequest>(
  "eventInsights/recordVisit",
  async ({ slug, ...body }) => {
    await api.post(`/events/${encodeURIComponent(slug)}/visit`, body);
  },
);

interface EventInsightsState {
  eventId: number | null;
  data: EventInsights | null;
  loading: boolean;
  error: "forbidden" | "failed" | null;
  /** Latest request; older answers (previous event or filter) are ignored. */
  requestId: string | null;
}

const initialState: EventInsightsState = { eventId: null, data: null, loading: false, error: null, requestId: null };

const slice = createSlice({
  name: "eventInsights",
  initialState,
  reducers: {},
  extraReducers: (b) => {
    b.addCase(fetchEventInsights.pending, (s, a) => {
      if (s.eventId !== a.meta.arg.eventId) s.data = null;
      s.eventId = a.meta.arg.eventId;
      s.loading = true;
      s.error = null;
      s.requestId = a.meta.requestId;
    });
    b.addCase(fetchEventInsights.fulfilled, (s, a) => {
      if (s.requestId !== a.meta.requestId) return;
      s.loading = false;
      s.data = a.payload;
    });
    b.addCase(fetchEventInsights.rejected, (s, a) => {
      if (s.requestId !== a.meta.requestId) return;
      s.loading = false;
      s.error = a.payload ?? "failed";
    });
  },
});

export default slice.reducer;
