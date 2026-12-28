import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";
import api from "@/lib/api";
import type { OxxoVoucher } from "@shared/oxxoVoucher";

export const fetchOxxoVoucher = createAsyncThunk<
  OxxoVoucher,
  { paymentPublicUuid: string },
  { rejectValue: "not_found" | "failed" }
>("oxxoVoucher/fetch", async ({ paymentPublicUuid }, { rejectWithValue }) => {
  try {
    const { data } = await api.get<OxxoVoucher>(
      `/vouchers/${encodeURIComponent(paymentPublicUuid)}`,
    );
    return data;
  } catch (e) {
    const status = (e as { response?: { status?: number } })?.response?.status;
    return rejectWithValue(status === 404 ? "not_found" : "failed");
  }
});

interface OxxoVoucherState {
  id: string | null;
  data: OxxoVoucher | null;
  loading: boolean;
  error: "not_found" | "failed" | null;
}

const initialState: OxxoVoucherState = {
  id: null,
  data: null,
  loading: false,
  error: null,
};

const slice = createSlice({
  name: "oxxoVoucher",
  initialState,
  reducers: {},
  extraReducers: (b) => {
    b.addCase(fetchOxxoVoucher.pending, (s, a) => {
      if (s.id !== a.meta.arg.paymentPublicUuid) s.data = null;
      s.id = a.meta.arg.paymentPublicUuid;
      s.loading = true;
      s.error = null;
    })
      .addCase(fetchOxxoVoucher.fulfilled, (s, a) => {
        if (s.id !== a.meta.arg.paymentPublicUuid) return;
        s.loading = false;
        s.data = a.payload;
      })
      .addCase(fetchOxxoVoucher.rejected, (s, a) => {
        if (s.id !== a.meta.arg.paymentPublicUuid) return;
        s.loading = false;
        s.error = a.payload ?? "failed";
      });
  },
});

export default slice.reducer;
