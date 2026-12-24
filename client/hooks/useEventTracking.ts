import { useEffect } from "react";
import { activateEventTracking, deactivateEventTracking } from "@/lib/eventTracking";
import type { EventDetailResponse } from "@shared/api";

/**
 * Loads the organizer's trackers for this event page and turns them off when the page unmounts.
 * Re-fetches of the same event (wizard close, login) do not re-fire PageView.
 */
export function useEventTracking(detail: EventDetailResponse | null | undefined): void {
  const eventUuid = (detail?.event as { public_uuid?: string } | undefined)?.public_uuid ?? null;
  const title = detail?.event.title ?? "";
  const currency = detail?.categories?.[0]?.currency ?? "MXN";
  const trackingKey = detail?.tracking ? JSON.stringify(detail.tracking) : null;

  useEffect(() => {
    if (!eventUuid || !trackingKey) return;
    activateEventTracking(JSON.parse(trackingKey), { eventPublicUuid: eventUuid, eventTitle: title, currency });
    return () => deactivateEventTracking();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventUuid, trackingKey]);
}
