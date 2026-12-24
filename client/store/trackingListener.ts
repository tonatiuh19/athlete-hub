import { createListenerMiddleware, isAnyOf } from "@reduxjs/toolkit";
import {
  collectAdCookieIds,
  isEventTrackingActive,
  trackInitiateCheckout,
  trackRegistrationCompleted,
} from "@/lib/eventTracking";
import { reportCheckoutTrackingContext } from "@/store/slices/marketplaceSlice";
import {
  confirmRegistration,
  createRegistrationCheckout,
} from "@/store/slices/registrationCheckoutSlice";
import {
  confirmGroupRegistration,
  createGroupRegistrationCheckout,
} from "@/store/slices/groupRegistrationCheckoutSlice";
import type { RegistrationCheckoutResponse } from "@shared/api";

/**
 * Organizer marketing trackers react to checkout actions here (not in components), so the
 * single and group checkouts report the same events. Only runs while an event page has
 * activated its trackers (client/lib/eventTracking.ts).
 */
export const trackingListener = createListenerMiddleware();

trackingListener.startListening({
  matcher: isAnyOf(createRegistrationCheckout.fulfilled, createGroupRegistrationCheckout.fulfilled),
  effect: (action, api) => {
    if (!isEventTrackingActive()) return;
    const a = action as ReturnType<typeof createRegistrationCheckout.fulfilled>;
    const checkout = a.payload as RegistrationCheckoutResponse;
    if (!checkout?.paymentPublicUuid) return;
    trackInitiateCheckout({ amountCents: checkout.amountCents, paymentPublicUuid: checkout.paymentPublicUuid });
    const ids = collectAdCookieIds();
    if (ids && checkout.amountCents > 0) {
      void api.dispatch(
        reportCheckoutTrackingContext({ slug: a.meta.arg.slug, paymentPublicUuid: checkout.paymentPublicUuid, ...ids }),
      );
    }
  },
});

trackingListener.startListening({
  matcher: isAnyOf(confirmRegistration.fulfilled, confirmGroupRegistration.fulfilled),
  effect: (action, api) => {
    if (!isEventTrackingActive()) return;
    const a = action as ReturnType<typeof confirmRegistration.fulfilled>;
    if (!a.payload?.success || a.payload.requiresAction) return;
    const state = api.getState() as {
      registrationCheckout: { checkout: RegistrationCheckoutResponse | null };
      groupRegistration: { checkout: RegistrationCheckoutResponse | null };
    };
    const isGroup = confirmGroupRegistration.fulfilled.match(action);
    const checkout = isGroup ? state.groupRegistration.checkout : state.registrationCheckout.checkout;
    const uuid = a.meta.arg.paymentPublicUuid;
    const amountCents =
      checkout?.paymentPublicUuid === uuid ? checkout.amountCents : Number(a.payload.registration?.total_cents ?? 0);
    trackRegistrationCompleted({ amountCents, paymentPublicUuid: uuid });
  },
});
