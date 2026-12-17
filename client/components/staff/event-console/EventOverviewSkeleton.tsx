import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

function Bone({ className, delay = 0, style }: { className?: string; delay?: number; style?: React.CSSProperties }) {
  return <Skeleton className={className} style={{ ...style, ...(delay ? { animationDelay: `${delay}ms` } : {}) }} />;
}

/** Light bones on the dark hero / sidebar card. */
function DarkBone({ className, delay = 0 }: { className?: string; delay?: number }) {
  return (
    <div
      className={cn("animate-pulse rounded-md bg-white/10", className)}
      style={delay ? { animationDelay: `${delay}ms` } : undefined}
    />
  );
}

function Panel({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn("rounded-2xl border border-border bg-card p-5", className)}>{children}</div>;
}

/** Loading state shaped exactly like the Resumen dashboard, so nothing jumps when data lands. */
export default function EventOverviewSkeleton({ withFinance = true }: { withFinance?: boolean }) {
  return (
    <div className="space-y-5" data-testid="event-overview-skeleton" aria-busy="true">
      {/* Hero */}
      <div className="flex flex-col gap-4 rounded-2xl bg-triboo-black p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div className="min-w-0 flex-1 space-y-3">
          <DarkBone className="h-7 w-4/5 max-w-lg" />
          <DarkBone className="h-4 w-56" delay={80} />
          <div className="flex flex-wrap gap-2 pt-1">
            <DarkBone className="h-10 w-48 rounded-xl" delay={120} />
          </div>
          <div className="flex flex-wrap gap-2">
            <DarkBone className="h-6 w-52 rounded-full" delay={160} />
            <DarkBone className="h-6 w-60 rounded-full" delay={200} />
          </div>
        </div>
        <div className="flex h-[84px] w-36 shrink-0 flex-col items-center justify-center gap-2 rounded-xl bg-white/10">
          <DarkBone className="h-9 w-14" delay={100} />
          <DarkBone className="h-3 w-24" delay={140} />
        </div>
      </div>

      {/* Quick links */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="flex min-h-[52px] items-center gap-2.5 rounded-xl border border-border bg-card px-3">
            <Bone className="h-8 w-8 shrink-0 rounded-lg" delay={i * 40} />
            <Bone className="h-3.5 w-20" delay={i * 40 + 20} />
          </div>
        ))}
      </div>

      {/* KPIs */}
      <div className={cn("grid gap-3", withFinance ? "grid-cols-2 xl:grid-cols-4" : "grid-cols-2 lg:grid-cols-3")}>
        {Array.from({ length: withFinance ? 4 : 3 }).map((_, i) => (
          <div key={i} className="space-y-2 rounded-2xl border border-border bg-card p-4">
            <Bone className="h-3 w-20" delay={i * 50} />
            <Bone className="h-8 w-32" delay={i * 50 + 30} />
            <Bone className="h-3 w-28" delay={i * 50 + 60} />
          </div>
        ))}
      </div>

      {/* Secondary numbers */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-8">
        {Array.from({ length: withFinance ? 7 : 5 }).map((_, i) => (
          <div key={i} className="space-y-1.5 rounded-xl border border-border bg-card px-3 py-2.5">
            <Bone className="h-2.5 w-16" delay={i * 30} />
            <Bone className="h-5 w-12" delay={i * 30 + 20} />
          </div>
        ))}
      </div>

      {/* Pace + attention */}
      <div className="grid gap-4 lg:grid-cols-5">
        <Panel className="space-y-4 lg:col-span-3">
          <div className="flex items-start justify-between">
            <div className="space-y-2">
              <Bone className="h-4 w-44" />
              <Bone className="h-7 w-16" />
              <Bone className="h-3 w-56" />
            </div>
            <Bone className="h-9 w-40 rounded-xl" />
          </div>
          <div className="flex h-32 items-end gap-[3px]">
            {Array.from({ length: 30 }).map((_, i) => (
              <div key={i} className="flex h-full flex-1 items-end">
                <Bone className="w-full rounded-b-none rounded-t-sm" delay={i * 15} style={{ height: `${18 + ((i * 37) % 70)}%` }} />
              </div>
            ))}
          </div>
        </Panel>
        <Panel className="space-y-3 lg:col-span-2">
          <Bone className="h-4 w-40" />
          <Bone className="h-14 w-full rounded-xl" delay={60} />
          <Bone className="h-12 w-full rounded-xl" delay={120} />
        </Panel>
      </div>

      {/* Community */}
      <Panel className="space-y-4">
        <Bone className="h-4 w-28" />
        <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="space-y-2.5">
              <Bone className="h-3 w-24" delay={i * 60} />
              <Bone className="h-3 w-full rounded-full" delay={i * 60 + 30} />
              <Bone className="h-3 w-4/5" delay={i * 60 + 60} />
              <Bone className="h-3 w-3/5" delay={i * 60 + 90} />
            </div>
          ))}
        </div>
      </Panel>

      {/* Distances + money */}
      <div className="grid gap-4 lg:grid-cols-5">
        <Panel className={cn("space-y-4", withFinance ? "lg:col-span-3" : "lg:col-span-5")}>
          <Bone className="h-4 w-44" />
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="space-y-1.5">
              <div className="flex justify-between">
                <Bone className="h-3.5 w-12" delay={i * 60} />
                <Bone className="h-3.5 w-28" delay={i * 60 + 30} />
              </div>
              <Bone className="h-2.5 w-full rounded-full" delay={i * 60 + 60} />
            </div>
          ))}
        </Panel>
        {withFinance ? (
          <Panel className="space-y-2.5 lg:col-span-2">
            <Bone className="h-4 w-36" />
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="flex justify-between">
                <Bone className="h-3.5 w-28" delay={i * 50} />
                <Bone className="h-3.5 w-20" delay={i * 50 + 25} />
              </div>
            ))}
          </Panel>
        ) : null}
      </div>
    </div>
  );
}

/** Sidebar identity card while the event loads. */
export function EventConsoleIdentityCardSkeleton() {
  return (
    <div className="space-y-2 rounded-2xl bg-triboo-black p-3.5 pt-10" data-testid="console-identity-skeleton" aria-busy="true">
      <div className="flex justify-between">
        <DarkBone className="h-5 w-20 rounded-full" />
        <DarkBone className="h-5 w-14 rounded-full" delay={60} />
      </div>
      <DarkBone className="h-4 w-full" delay={90} />
      <DarkBone className="h-4 w-3/4" delay={120} />
      <DarkBone className="h-3 w-1/2" delay={150} />
      <DarkBone className="mt-1 h-8 w-full rounded-lg" delay={180} />
    </div>
  );
}
