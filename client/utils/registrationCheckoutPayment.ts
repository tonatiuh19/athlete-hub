import type { RegistrationCheckoutResponse } from "@shared/api";

/** Checkout session matches the current totals and is ready to show Stripe/MP or confirm $0. */
/** "", null and undefined all mean "no code" (group state stores ""); compare case-insensitively. */
function normalizeDiscountCode(code: string | null | undefined): string | undefined {
  const trimmed = code?.trim();
  return trimmed ? trimmed.toUpperCase() : undefined;
}

export function registrationCheckoutIsReady(
  checkout: RegistrationCheckoutResponse | null,
  totalCents: number,
  appliedDiscountCode?: string,
): boolean {
  if (!checkout) return false;
  if (checkout.amountCents !== totalCents) return false;
  if (normalizeDiscountCode(checkout.discountCode) !== normalizeDiscountCode(appliedDiscountCode)) {
    return false;
  }
  if (totalCents === 0) return Boolean(checkout.paymentPublicUuid);
  if (checkout.provider === "mercadopago") {
    return Boolean(checkout.mpPreferenceId && checkout.mpPublicKey);
  }
  return Boolean(checkout.clientSecret);
}

export function registrationCheckoutEnsureKey(
  totalCents: number,
  appliedDiscountCode?: string,
): string {
  return `${normalizeDiscountCode(appliedDiscountCode) ?? ""}:${totalCents}`;
}
