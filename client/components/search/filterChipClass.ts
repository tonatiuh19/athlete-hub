import { cn } from "@/lib/utils";

/** Pill toggle used by sport, date, price and city quick filters. */
export const filterChipClass = (active: boolean) =>
  cn(
    "inline-flex shrink-0 snap-start items-center gap-2 rounded-full border px-3.5 py-2 text-xs font-semibold transition-all duration-200 active:scale-[0.97] touch-manipulation",
    active
      ? "border-primary/60 bg-primary/15 text-primary shadow-glow-triboo"
      : "border-border/70 bg-card/80 text-foreground/90 hover:border-primary/35 hover:bg-primary/5",
  );
