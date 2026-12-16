import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, Lock, Timer } from "lucide-react";
import { cn } from "@/lib/utils";
import { getCountdownParts } from "@/utils/eventCountdown";
import {
  isTierPriceHidden,
  type PriceTierCategory,
  type PriceTierItem,
} from "@shared/priceTiers";

/** Live-ticking label: "5d 02h" → "3h 07m" → "04m 09s". */
export function formatTierCountdown(targetIso: string, nowMs: number): string | null {
  const p = getCountdownParts(targetIso, nowMs);
  if (p.isPast) return null;
  const pad = (n: number) => String(n).padStart(2, "0");
  if (p.days > 0) return `${p.days}d ${pad(p.hours)}h`;
  if (p.hours > 0) return `${p.hours}h ${pad(p.minutes)}m`;
  return `${pad(p.minutes)}m ${pad(p.seconds)}s`;
}

function useTicker(active: boolean, intervalMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [active, intervalMs]);
  return now;
}

export interface PriceTierLadderProps<T extends PriceTierCategory> {
  item: PriceTierItem<T>;
  /** Formats a tier's own price (athlete-facing total). */
  formatPrice: (category: T) => string;
  /** IANA zone of the event, for the exact opening time. */
  timeZone?: string | null;
  /** Called once when the countdown reaches zero so the parent can re-evaluate tiers. */
  onElapsed?: () => void;
  /** Staff "time travel": freeze the clock at this instant instead of ticking. */
  frozenNowMs?: number;
  className?: string;
}

/**
 * Festival-style ladder inside a ticket card: past tiers struck through, the current tier lit,
 * future tiers locked (their prices stay hidden), plus a live countdown to the next change.
 */
export default function PriceTierLadder<T extends PriceTierCategory>({
  item,
  formatPrice,
  timeZone,
  onElapsed,
  frozenNowMs,
  className,
}: PriceTierLadderProps<T>) {
  const { t, i18n } = useTranslation();
  const tiers = item.tiers ?? [];
  const change = item.nextChange;
  const ticking = Boolean(change) && frozenNowMs == null;
  const live = useTicker(ticking, 1000);
  const now = frozenNowMs ?? live;
  const remaining = change ? formatTierCountdown(change.at, now) : null;

  // Fire once per boundary (re-renders or a new callback identity must not repeat it).
  const elapsedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!ticking || !change || remaining) return;
    if (elapsedFor.current === change.at) return;
    elapsedFor.current = change.at;
    onElapsed?.();
  }, [ticking, change, remaining, onElapsed]);

  const priceHidden = isTierPriceHidden(item);

  if (tiers.length < 2) return null;

  const exactOpening =
    change?.kind === "opens"
      ? new Intl.DateTimeFormat(i18n.language, {
          weekday: "short",
          day: "numeric",
          month: "short",
          hour: "2-digit",
          minute: "2-digit",
          ...(timeZone ? { timeZone } : {}),
        }).format(new Date(change.at))
      : null;

  return (
    <div className={cn("space-y-2", className)}>
      <ol
        className="grid gap-1.5"
        style={{ gridTemplateColumns: `repeat(${tiers.length}, minmax(0, 1fr))` }}
        aria-label={t("eventDetail.tiers.ladderAria", { group: item.group ?? "" })}
      >
        {tiers.map((tier) => {
          const soldOut = tier.status === "sold_out" && !tier.isCurrent;
          const past = (tier.status === "closed" || soldOut) && !tier.isCurrent;
          const current = tier.isCurrent;
          const future = !past && !current;
          return (
            <li
              key={tier.category.id}
              className={cn(
                "relative min-w-0 rounded-lg border px-2 py-1.5 text-center transition-all duration-300",
                current &&
                  tier.status === "open" &&
                  "border-accent/60 bg-accent/10 shadow-[0_0_0_3px_hsl(var(--accent)/0.12)]",
                current && tier.status !== "open" && "border-primary/40 bg-primary/5",
                past && "border-border/60 bg-muted/40",
                future && "border-dashed border-border bg-card/40",
              )}
              aria-current={current ? "step" : undefined}
              title={tier.label}
            >
              {current && tier.status === "open" ? (
                <span className="absolute -top-1 right-1.5 flex h-2 w-2" aria-hidden>
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-accent opacity-60" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-accent" />
                </span>
              ) : null}
              <p
                className={cn(
                  "flex items-center justify-center gap-1 truncate text-[10px] font-bold uppercase tracking-wide",
                  current ? "text-foreground" : "text-muted-foreground",
                  past && "line-through decoration-muted-foreground/60",
                )}
              >
                {past ? <Check className="h-3 w-3 shrink-0" aria-hidden /> : null}
                {future ? <Lock className="h-3 w-3 shrink-0" aria-hidden /> : null}
                <span className="truncate">{tier.label}</span>
              </p>
              <p
                className={cn(
                  "mt-0.5 truncate text-xs tabular-nums",
                  current ? "font-bold text-primary" : "text-muted-foreground",
                  past && "line-through",
                )}
              >
                {soldOut
                  ? t("eventDetail.tiers.soldOut")
                  : future || (current && priceHidden)
                    ? t("eventDetail.tiers.soon")
                    : formatPrice(tier.category)}
              </p>
              <span className="sr-only">
                {soldOut
                  ? t("eventDetail.tiers.srSoldOut")
                  : past
                  ? t("eventDetail.tiers.srPast")
                  : current
                    ? t("eventDetail.tiers.srCurrent")
                    : t("eventDetail.tiers.srFuture")}
              </span>
            </li>
          );
        })}
      </ol>

      {change && remaining ? (
        <div
          className={cn(
            "flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded-lg px-2.5 py-1.5 text-xs",
            change.kind === "opens"
              ? "bg-primary/10 text-primary"
              : "bg-accent/10 text-accent",
          )}
          role="timer"
          aria-live="off"
        >
          <Timer className="h-3.5 w-3.5 shrink-0" aria-hidden />
          <span className="font-semibold tabular-nums">
            {change.kind === "opens"
              ? t("eventDetail.tiers.opensIn", { time: remaining })
              : change.kind === "price_up"
                ? t("eventDetail.tiers.priceUpIn", { time: remaining })
                : t("eventDetail.tiers.closesIn", { time: remaining })}
          </span>
          {exactOpening ? (
            <span className="text-[11px] text-muted-foreground">{exactOpening}</span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
