/**
 * Code-split loaders for the event console sections. App.tsx builds its lazy routes from
 * these, and the console layout warms them up once it is idle, so switching sections never
 * waits on a download (and never shows a loading state).
 */
export const eventConsoleSectionLoaders = {
  hub: () => import("@/pages/staff/EventHub"),
  edit: () => import("@/pages/staff/EventEdit"),
  results: () => import("@/pages/staff/EventResults"),
  cobros: () => import("@/components/staff/event-console/EventConsoleCobros"),
  insights: () => import("@/components/staff/event-console/EventConsoleInsights"),
  comunicacion: () => import("@/components/staff/event-console/EventConsoleComunicacion"),
  marketing: () => import("@/components/staff/event-console/EventConsoleMarketing"),
  advanced: () => import("@/components/staff/event-console/EventConsoleAdvanced"),
} as const;

let prefetched = false;

/** Downloads every section chunk in the background (once per page load). */
export function prefetchEventConsoleSections(): void {
  if (prefetched || typeof window === "undefined") return;
  prefetched = true;
  const run = () => {
    for (const load of Object.values(eventConsoleSectionLoaders)) {
      void load().catch(() => {
        // A failed prefetch is harmless: the route loads (and reports) it on navigation.
      });
    }
  };
  const idle = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number })
    .requestIdleCallback;
  if (idle) idle(run, { timeout: 2500 });
  else window.setTimeout(run, 1200);
}
