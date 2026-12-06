import { useTranslation } from "react-i18next";
import { ShimmerBone } from "@/components/home/homeSkeletonPrimitives";

/**
 * Event page placeholder that mirrors the real layout (header, gallery,
 * title, date/place rows, tabs, countdown + tickets sidebar, mobile CTA bar)
 * so content swaps in without a layout jump.
 */
export default function EventDetailSkeleton() {
  const { t } = useTranslation();

  return (
    <div
      className="flex flex-1 flex-col w-full min-w-0 min-h-full overflow-x-clip bg-background"
      role="status"
      aria-busy="true"
      aria-label={t("eventDetail.loading")}
    >
      <span className="sr-only">{t("eventDetail.loading")}</span>

      {/* Sticky header */}
      <div className="sticky top-0 z-50 border-b border-border/80 bg-background/90 backdrop-blur-xl">
        <div className="max-w-6xl mx-auto w-full px-4 md:px-6 py-2.5 flex items-center gap-3">
          <ShimmerBone className="h-9 w-9 shrink-0 rounded-full" />
          <ShimmerBone className="h-7 w-7 shrink-0 rounded-full" />
          <ShimmerBone className="h-4 w-40" />
          <ShimmerBone className="ml-auto h-9 w-24 rounded-full" />
        </div>
      </div>

      <div className="max-w-6xl mx-auto w-full min-w-0 px-4 md:px-6 py-6 md:py-10 pb-28 lg:pb-10" aria-hidden>
        <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(280px,340px)] gap-8 lg:gap-10 items-start">
          {/* Main column */}
          <div className="min-w-0 space-y-6 md:space-y-8">
            <div className="relative overflow-hidden rounded-2xl border border-border/60">
              <ShimmerBone className="aspect-[16/9] w-full rounded-none" />
              <div className="absolute bottom-3 right-3 flex gap-2">
                <ShimmerBone className="h-8 w-8 rounded-full bg-background/60" />
                <ShimmerBone className="h-8 w-12 rounded-full bg-background/60" />
                <ShimmerBone className="h-8 w-8 rounded-full bg-background/60" />
              </div>
            </div>

            <div className="space-y-4">
              <div className="flex items-center gap-2">
                <ShimmerBone className="h-3 w-16" />
                <ShimmerBone className="h-4 w-28 rounded-md" />
              </div>
              <div className="space-y-2.5">
                <ShimmerBone className="h-8 md:h-11 w-[92%]" />
                <ShimmerBone className="h-8 md:h-11 w-[70%]" />
              </div>
              <div className="flex items-center gap-2">
                <ShimmerBone className="h-7 w-7 rounded-full" />
                <ShimmerBone className="h-4 w-36" />
              </div>
              <div className="space-y-2 max-w-2xl">
                <ShimmerBone className="h-4 w-full" />
                <ShimmerBone className="h-4 w-[85%]" />
              </div>
              <div className="flex flex-col gap-3 pt-1">
                {[0, 1].map((row) => (
                  <div key={row} className="flex items-start gap-3">
                    <ShimmerBone className="h-11 w-11 shrink-0 rounded-xl" />
                    <div className="min-w-0 flex-1 space-y-2 pt-1">
                      <ShimmerBone className="h-4 w-[60%] max-w-xs" />
                      <ShimmerBone className="h-3 w-[40%] max-w-[12rem]" />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Mobile countdown (sidebar is desktop-only) */}
            <div className="lg:hidden">
              <CountdownSkeleton />
            </div>

            {/* Tabs + content */}
            <div className="space-y-6">
              <div className="flex gap-1 rounded-lg border border-border bg-card/80 p-1">
                {[20, 18, 18, 24].map((w, i) => (
                  <ShimmerBone key={i} className="h-8 rounded-md" style={{ width: `${w}%` }} />
                ))}
              </div>
              <div className="grid sm:grid-cols-2 gap-4">
                {[0, 1].map((card) => (
                  <div key={card} className="rounded-2xl border border-border/70 bg-card/60 p-5 space-y-3">
                    <ShimmerBone className="h-5 w-24" />
                    <ShimmerBone className="h-3 w-16" />
                    <ShimmerBone className="h-3 w-full" />
                    <ShimmerBone className="h-3 w-[80%]" />
                    <div className="flex items-center justify-between pt-2">
                      <ShimmerBone className="h-3 w-12" />
                      <ShimmerBone className="h-6 w-28" />
                    </div>
                    <ShimmerBone className="h-10 w-full rounded-xl" />
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Desktop sidebar */}
          <div className="hidden lg:block space-y-4 lg:sticky lg:top-24">
            <div className="overflow-hidden rounded-2xl border border-border bg-card/80">
              <CountdownSkeleton bare />
              <div className="p-5 space-y-4 border-t border-border/60">
                <ShimmerBone className="h-5 w-40" />
                <ShimmerBone className="h-3 w-24" />
                <ShimmerBone className="h-7 w-32" />
                <ShimmerBone className="h-11 w-full rounded-xl" />
                <ShimmerBone className="h-10 w-full rounded-xl" />
              </div>
            </div>
            <div className="overflow-hidden rounded-2xl border border-border bg-card/80">
              <div className="p-4 space-y-2">
                <ShimmerBone className="h-3 w-20" />
                <ShimmerBone className="h-4 w-48" />
              </div>
              <ShimmerBone className="h-44 w-full rounded-none" />
            </div>
          </div>
        </div>
      </div>

      {/* Mobile bottom CTA bar */}
      <div
        className="lg:hidden fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 backdrop-blur px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))] flex items-center justify-between gap-3"
        aria-hidden
      >
        <div className="space-y-1.5">
          <ShimmerBone className="h-3 w-12" />
          <ShimmerBone className="h-5 w-24" />
        </div>
        <ShimmerBone className="h-11 w-32 rounded-xl" />
      </div>
    </div>
  );
}

function CountdownSkeleton({ bare = false }: { bare?: boolean }) {
  return (
    <div className={bare ? "px-4 pt-3 pb-4" : "rounded-2xl border border-border bg-card/80 px-4 pt-3 pb-4"}>
      <ShimmerBone className="mx-auto mb-3 h-3 w-32" />
      <div className="flex justify-center gap-3">
        {[3, 2, 2, 2].map((digits, g) => (
          <div key={g} className="flex flex-col items-center gap-1.5">
            <ShimmerBone className="h-2.5 w-8" />
            <div className="flex gap-1">
              {Array.from({ length: digits }).map((_, d) => (
                <ShimmerBone key={d} className="h-9 w-6 rounded-md" />
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
