import { useEffect } from "react";
import { getStaffToken } from "@/lib/api";
import { useAppDispatch } from "@/store/hooks";
import { recordEventVisit } from "@/store/slices/eventInsightsSlice";
import { classifyVisit, VISIT_SOURCE_PARAM } from "@shared/eventVisits";

/**
 * Counts one anonymous visit per browser session and event (source + campaign only).
 * The team's own browsers (signed in to staff) are not counted.
 */
export function useEventVisit(slug: string | undefined): void {
  const dispatch = useAppDispatch();
  useEffect(() => {
    if (!slug) return;
    const { source, campaign } = classifyVisit({
      search: window.location.search,
      referrer: document.referrer,
      host: window.location.host,
    });
    const url = new URL(window.location.href);
    if (url.searchParams.has(VISIT_SOURCE_PARAM)) {
      url.searchParams.delete(VISIT_SOURCE_PARAM);
      window.history.replaceState(window.history.state, "", url);
    }
    if (getStaffToken()) return;
    const key = `triboo_visit_${slug}`;
    try {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, "1");
    } catch {
      return; // Storage blocked: can't tell a reload from a visit, so don't inflate the count.
    }
    void dispatch(recordEventVisit({ slug, source, campaign: campaign || null }));
  }, [dispatch, slug]);
}
