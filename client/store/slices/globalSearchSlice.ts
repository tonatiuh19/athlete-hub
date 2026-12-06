import { createAsyncThunk, createSlice, type PayloadAction } from "@reduxjs/toolkit";
import api from "@/lib/api";
import type { EventListItem, SearchSuggestResponse } from "@shared/api";
import type { MarketplaceFilters } from "@/store/slices/marketplaceSlice";
import { buildMarketplaceQueryParams } from "@/utils/eventsBrowseFilters";

/** Live results shown inside the full-screen search (a short preview of /events). */
const PREVIEW_LIMIT = 6;

interface GlobalSearchState {
  open: boolean;
  /** Incremented on each open so the overlay can re-seed its draft. */
  openGen: number;
  previewEvents: EventListItem[];
  previewTotal: number;
  previewLoading: boolean;
  previewError: boolean;
  suggestions: SearchSuggestResponse | null;
  suggestionsLoading: boolean;
}

const initialState: GlobalSearchState = {
  open: false,
  openGen: 0,
  previewEvents: [],
  previewTotal: 0,
  previewLoading: false,
  previewError: false,
  suggestions: null,
  suggestionsLoading: false,
};

export const fetchGlobalSearchPreview = createAsyncThunk(
  "globalSearch/preview",
  async (filters: MarketplaceFilters, { signal }) => {
    const { data } = await api.get("/events", {
      params: { ...buildMarketplaceQueryParams(filters), limit: PREVIEW_LIMIT },
      signal,
    });
    return {
      events: data.events as EventListItem[],
      total: Number(data.total ?? 0),
    };
  },
);

export const fetchGlobalSearchSuggestions = createAsyncThunk(
  "globalSearch/suggest",
  async (q: string, { signal }) => {
    const { data } = await api.get<SearchSuggestResponse>("/search/suggest", {
      params: { q: q.trim() },
      signal,
    });
    return data;
  },
);

const globalSearchSlice = createSlice({
  name: "globalSearch",
  initialState,
  reducers: {
    openGlobalSearch(state) {
      if (!state.open) state.openGen += 1;
      state.open = true;
    },
    closeGlobalSearch(state) {
      state.open = false;
    },
    clearGlobalSearchSuggestions(state) {
      state.suggestions = null;
      state.suggestionsLoading = false;
    },
  },
  extraReducers: (b) => {
    b.addCase(fetchGlobalSearchPreview.pending, (s) => {
      s.previewLoading = true;
      s.previewError = false;
    });
    b.addCase(fetchGlobalSearchPreview.fulfilled, (s, a) => {
      s.previewLoading = false;
      s.previewEvents = a.payload.events;
      s.previewTotal = a.payload.total;
    });
    b.addCase(fetchGlobalSearchPreview.rejected, (s, a) => {
      if (a.meta.aborted) return;
      s.previewLoading = false;
      s.previewError = true;
    });
    b.addCase(fetchGlobalSearchSuggestions.pending, (s) => {
      s.suggestionsLoading = true;
    });
    b.addCase(fetchGlobalSearchSuggestions.fulfilled, (s, a) => {
      s.suggestionsLoading = false;
      s.suggestions = a.payload;
    });
    b.addCase(fetchGlobalSearchSuggestions.rejected, (s, a) => {
      if (a.meta.aborted) return;
      s.suggestionsLoading = false;
      s.suggestions = null;
    });
  },
});

export const { openGlobalSearch, closeGlobalSearch, clearGlobalSearchSuggestions } =
  globalSearchSlice.actions;

export default globalSearchSlice.reducer;
