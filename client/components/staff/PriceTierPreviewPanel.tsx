import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { AlertTriangle, CalendarClock, CheckCircle2, Eye, Layers } from "lucide-react";
import { cn } from "@/lib/utils";
import { Switch } from "@/components/ui/switch";
import {
  collapsePriceTiers,
  priceTierIssues,
  sortTiers,
  type PriceTierCategory,
} from "@shared/priceTiers";

export interface PriceTierPreviewPanelProps<T extends PriceTierCategory> {
  categories: T[];
  /** Instant the preview simulates; null = now. */
  viewAtMs: number | null;
  onViewAtChange: (ms: number | null) => void;
  showAllStages: boolean;
  onShowAllStagesChange: (value: boolean) => void;
  timeZone?: string | null;
  className?: string;
}

/**
 * Staff-only guide above the preview's ticket cards: explains that athletes see one tier per
 * price group, draws each group's timeline, flags gaps / overlaps, and lets the organizer
 * "time travel" to any tier's start to see exactly what athletes will see then.
 */
export default function PriceTierPreviewPanel<T extends PriceTierCategory>({
  categories,
  viewAtMs,
  onViewAtChange,
  showAllStages,
  onShowAllStagesChange,
  timeZone,
  className,
}: PriceTierPreviewPanelProps<T>) {
  const { t, i18n } = useTranslation();
  const nowMs = viewAtMs ?? Date.now();

  const fmt = useMemo(
    () =>
      new Intl.DateTimeFormat(i18n.language, {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
        ...(timeZone ? { timeZone } : {}),
      }),
    [i18n.language, timeZone],
  );
  const fmtDate = (iso: string | null | undefined) => (iso ? fmt.format(new Date(iso)) : null);

  const groups = useMemo(
    () => collapsePriceTiers(categories, nowMs).filter((i) => i.tiers),
    [categories, nowMs],
  );
  const issues = useMemo(() => priceTierIssues(categories), [categories]);

  /** Jump targets: each distinct tier opening across groups ("Regular · 21 dic"). */
  const jumps = useMemo(() => {
    const seen = new Map<number, string>();
    for (const g of groups) {
      for (const tier of sortTiers(g.tiers!.map((x) => x.category))) {
        const at = tier.registration_opens_at ? Date.parse(tier.registration_opens_at) : NaN;
        if (Number.isFinite(at) && !seen.has(at)) {
          const label = g.tiers!.find((x) => x.category.id === tier.id)?.label ?? tier.name;
          seen.set(at, label);
        }
      }
    }
    return [...seen.entries()].sort((a, b) => a[0] - b[0]);
  }, [groups]);

  if (groups.length === 0) return null;

  return (
    <div
      className={cn(
        "rounded-2xl border border-primary/25 bg-primary/5 p-3 sm:p-4 space-y-3 animate-in fade-in slide-in-from-top-1 duration-300",
        className,
      )}
    >
      <div className="flex items-start gap-2.5">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary">
          <Layers className="h-4 w-4" aria-hidden />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-foreground">{t("staffPortal.tierPreview.title")}</p>
          <p className="text-xs text-muted-foreground">{t("staffPortal.tierPreview.body")}</p>
        </div>
      </div>

      <ul className="space-y-2">
        {groups.map((g) => (
          <li key={g.group} className="min-w-0">
            <p className="mb-1 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
              {g.group}
            </p>
            <ol className="flex flex-wrap items-center gap-1">
              {g.tiers!.map((tier, i) => (
                <li key={tier.category.id} className="flex items-center gap-1 min-w-0">
                  {i > 0 ? <span className="h-px w-2 bg-border" aria-hidden /> : null}
                  <span
                    className={cn(
                      "inline-flex max-w-full flex-col rounded-lg border px-2 py-1 text-[10px] leading-tight",
                      tier.isCurrent && tier.status === "open"
                        ? "border-accent/60 bg-accent/10 text-foreground"
                        : tier.isCurrent
                          ? "border-primary/40 bg-card text-foreground"
                          : tier.status === "closed" || tier.status === "sold_out"
                            ? "border-border bg-muted/50 text-muted-foreground line-through"
                            : "border-dashed border-border bg-card text-muted-foreground",
                    )}
                    aria-current={tier.isCurrent ? "step" : undefined}
                  >
                    <span className="font-semibold truncate">
                      {tier.label}
                      {tier.status === "sold_out" ? ` · ${t("eventDetail.tiers.soldOut")}` : ""}
                    </span>
                    <span className="tabular-nums truncate">
                      {fmtDate(tier.category.registration_opens_at) ?? "…"} →{" "}
                      {fmtDate(tier.category.registration_closes_at) ?? "…"}
                    </span>
                  </span>
                </li>
              ))}
            </ol>
          </li>
        ))}
      </ul>

      {issues.length > 0 ? (
        <ul className="space-y-1 rounded-xl border border-destructive/30 bg-destructive/5 p-2.5">
          {issues.map((issue, i) => (
            <li key={i} className="flex items-start gap-1.5 text-xs text-destructive">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              <span>
                {issue.kind === "gap"
                  ? t("staffPortal.tierPreview.issueGap", {
                      group: issue.group,
                      from: fmtDate(issue.from),
                      to: fmtDate(issue.to),
                    })
                  : issue.kind === "overlap"
                    ? t("staffPortal.tierPreview.issueOverlap", {
                        group: issue.group,
                        a: issue.tiers[0],
                        b: issue.tiers[1],
                      })
                    : t("staffPortal.tierPreview.issueMissing", { tier: issue.tiers[0] })}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <CheckCircle2 className="h-3.5 w-3.5 text-primary" aria-hidden />
          {t("staffPortal.tierPreview.noIssues")}
        </p>
      )}

      <div className="space-y-1.5 border-t border-primary/15 pt-2.5">
        <p className="flex items-center gap-1.5 text-[11px] font-semibold text-foreground">
          <CalendarClock className="h-3.5 w-3.5 text-primary" aria-hidden />
          {t("staffPortal.tierPreview.viewAs")}
        </p>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("staffPortal.tierPreview.viewAs")}>
          <button
            type="button"
            onClick={() => onViewAtChange(null)}
            aria-pressed={viewAtMs == null}
            className={cn(
              "rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors touch-manipulation",
              viewAtMs == null
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card text-foreground hover:border-primary/50",
            )}
          >
            {t("staffPortal.tierPreview.today")}
          </button>
          {jumps.map(([at, label]) => (
            <button
              key={at}
              type="button"
              onClick={() => onViewAtChange(at)}
              aria-pressed={viewAtMs === at}
              className={cn(
                "rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors touch-manipulation",
                viewAtMs === at
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-card text-foreground hover:border-primary/50",
              )}
            >
              {label} · {fmt.format(new Date(at))}
            </button>
          ))}
        </div>
        <label className="flex cursor-pointer items-center justify-between gap-2 pt-1 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <Eye className="h-3.5 w-3.5" aria-hidden />
            {t("staffPortal.tierPreview.showAll")}
          </span>
          <Switch checked={showAllStages} onCheckedChange={onShowAllStagesChange} />
        </label>
      </div>
    </div>
  );
}
