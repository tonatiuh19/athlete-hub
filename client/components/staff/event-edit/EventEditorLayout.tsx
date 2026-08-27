import type { ReactNode } from "react";
import EventCreateLivePreview from "@/components/staff/event-create/EventCreateLivePreview";
import type { EventCreatePreviewData } from "@/components/staff/event-create/types";
import { cn } from "@/lib/utils";

export interface EventEditorLayoutProps {
  header: ReactNode;
  alerts?: ReactNode;
  navMobile?: ReactNode;
  navDesktop?: ReactNode;
  preview: EventCreatePreviewData;
  children: ReactNode;
  className?: string;
}

/**
 * Full-width event editor shell: guide | main | live preview.
 * Uses the staff main max width (1600px) — no nested max-width.
 */
export default function EventEditorLayout({
  header,
  alerts,
  navMobile,
  navDesktop,
  preview,
  children,
  className,
}: EventEditorLayoutProps) {
  return (
    <div
      className={cn(
        "w-full min-w-0 space-y-4 animate-slide-up",
        className,
      )}
    >
      {header}
      {alerts}
      {navMobile}

      {/* Flat 3-col on xl: guide + main stretch + preview */}
      <div
        className={cn(
          "grid grid-cols-1 gap-5 items-start w-full",
          "lg:grid-cols-[minmax(0,1fr)_minmax(260px,300px)]",
          "xl:grid-cols-[13rem_minmax(0,1fr)_minmax(260px,300px)]",
        )}
      >
        {navDesktop ? (
          <div className="hidden xl:block min-w-0">{navDesktop}</div>
        ) : null}

        <div className="min-w-0 w-full order-1 xl:order-none">{children}</div>

        <aside className="hidden lg:block sticky top-4 min-w-0 order-2 xl:order-none">
          <div className="rounded-2xl border border-border bg-card/40 p-3 xl:p-4">
            <EventCreateLivePreview data={preview} />
          </div>
        </aside>
      </div>

      <div className="lg:hidden rounded-2xl border border-border bg-card/40 p-4">
        <EventCreateLivePreview data={preview} />
      </div>
    </div>
  );
}
