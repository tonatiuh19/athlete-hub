import { beforeEach, describe, expect, it, vi } from "vitest";
import { configureStore } from "@reduxjs/toolkit";

const post = vi.fn();
vi.mock("@/lib/api", () => ({
  default: { post: (...a: unknown[]) => post(...a) },
  athleteAuthHeaders: () => ({}),
}));

import { createGroupRegistrationCheckout } from "@/store/slices/groupRegistrationCheckoutSlice";

const store = () => configureStore({ reducer: (s = {}) => s });
const args = { slug: "evt", lineItems: [], idempotencyKey: "old-key" };
const apiError = (code: string) =>
  Object.assign(new Error(code), { response: { status: 409, data: { code, error: "x" } } });
const alreadyPaid = apiError("checkout_already_paid");

describe("createGroupRegistrationCheckout: spent checkout ID", () => {
  beforeEach(() => post.mockReset());

  it("retries once with a NEW id when the old one was already paid", async () => {
    post.mockRejectedValueOnce(alreadyPaid).mockResolvedValueOnce({ data: { paymentPublicUuid: "new" } });
    const res = await store().dispatch(createGroupRegistrationCheckout(args));
    expect(res.type).toMatch(/fulfilled$/);
    expect(post).toHaveBeenCalledTimes(2);
    const firstKey = post.mock.calls[0][1].idempotencyKey;
    const secondKey = post.mock.calls[1][1].idempotencyKey;
    expect(firstKey).toBe("old-key");
    expect(secondKey).not.toBe("old-key");
    expect(secondKey).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("does not loop: a second 'already paid' is surfaced as an error", async () => {
    post.mockRejectedValueOnce(alreadyPaid).mockRejectedValueOnce(alreadyPaid);
    const res = await store().dispatch(createGroupRegistrationCheckout(args));
    expect(res.type).toMatch(/rejected$/);
    expect(post).toHaveBeenCalledTimes(2);
    expect((res.payload as { code?: string }).code).toBe("checkout_already_paid");
  });

  it("other errors are not retried", async () => {
    post.mockRejectedValueOnce(apiError("category_sold_out"));
    const res = await store().dispatch(createGroupRegistrationCheckout(args));
    expect((res.payload as { code?: string }).code).toBe("category_sold_out");
    expect(post).toHaveBeenCalledTimes(1);
  });
});
