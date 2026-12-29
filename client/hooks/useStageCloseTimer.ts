import { useEffect, useRef } from "react";
import { useAppDispatch } from "@/store/hooks";
import { stageClosed, type StageClosedScope } from "@/store/stageClosed";
import { getCategoryWindowStatus } from "@shared/eventLifecycle";
import { currentStageOf } from "@shared/priceTiers";
import type { EventCategory } from "@shared/api";

const CHECK_MS = 5_000;

/**
 * While a checkout is open, notices that a selected category's price stage ended. Checked on a short
 * interval and when the tab comes back (timers sleep in background tabs). Paused while paying.
 */
export function useStageCloseTimer(args: {
  enabled: boolean;
  scope: StageClosedScope;
  categoryIds: number[];
  categories: EventCategory[] | undefined;
}) {
  const dispatch = useAppDispatch();
  const { enabled, scope, categories } = args;
  const idsKey = args.categoryIds.join(",");

  /** Stages with nothing on sale after them are reported once, not on every check. */
  const reportedWithoutReplacement = useRef("");

  useEffect(() => {
    if (!enabled || !categories?.length || !idsKey) return;
    const ids = new Set(idsKey.split(",").map(Number));
    const check = () => {
      const now = Date.now();
      const closed = categories.filter(
        (c) => ids.has(c.id) && getCategoryWindowStatus(c, now) === "closed",
      );
      if (closed.length === 0) return;
      const replacements = Object.fromEntries(
        closed.map((c) => [c.id, currentStageOf(c.id, categories, now)?.id ?? null]),
      );
      if (Object.values(replacements).some((id) => id == null)) {
        const key = closed.map((c) => c.id).join(",");
        if (reportedWithoutReplacement.current === key) return;
        reportedWithoutReplacement.current = key;
      }
      dispatch(stageClosed({ scope, replacements }));
    };
    check();
    const id = window.setInterval(check, CHECK_MS);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", check);
    };
  }, [enabled, scope, idsKey, categories, dispatch]);
}
