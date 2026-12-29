import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { ArrowRight, CheckCircle2, Clock } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { StageChange } from "@/store/stageClosed";
import { formatPriceMxn } from "@/utils/eventFormat";

/**
 * The price stage ended while the runner was checking out: shows old → new ticket price and asks
 * them to accept it. Payment stays locked until they do.
 */
export default function StageChangeNotice({
  change,
  onAccept,
}: {
  change: StageChange;
  onAccept: () => void;
}) {
  const { t, i18n } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  // The runner may be scrolled down at the pay button when the price moves: bring this into view.
  useEffect(() => {
    if (!change.accepted) ref.current?.scrollIntoView?.({ block: "center", behavior: "smooth" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [change.rows]);
  const stages = [...new Set(change.rows.map((r) => r.fromStage))].join(", ");
  return (
    <div
      ref={ref}
      role="alert"
      data-testid="stage-change"
      className="animate-in fade-in slide-in-from-top-2 space-y-3 rounded-2xl border-2 border-primary/50 bg-primary/5 p-4"
    >
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
          <Clock className="h-5 w-5" aria-hidden />
        </span>
        <div className="min-w-0">
          <p className="text-base font-bold text-foreground">
            {t("registrationWizard.stageChange.title", { stage: stages })}
          </p>
          <p className="text-sm text-muted-foreground">
            {t("registrationWizard.stageChange.body")}
          </p>
        </div>
      </div>
      <ul className="space-y-2">
        {change.rows.map((row) => (
          <li
            key={row.key}
            className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-xl bg-card px-3 py-2 text-sm"
          >
            <span className="font-semibold text-foreground">
              {row.distance} · {row.toStage}
            </span>
            <span className="flex items-center gap-2 tabular-nums">
              <s className="text-muted-foreground">
                {formatPriceMxn(row.fromCents, i18n.language)}
              </s>
              <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
              <strong className="text-foreground">
                {formatPriceMxn(row.toCents, i18n.language)}
              </strong>
            </span>
          </li>
        ))}
      </ul>
      {change.accepted ? (
        <p className="flex items-center gap-2 text-sm font-semibold text-success">
          <CheckCircle2 className="h-4 w-4" aria-hidden />
          {t("registrationWizard.stageChange.accepted")}
        </p>
      ) : (
        <Button type="button" className="w-full btn-primary font-bold" onClick={onAccept}>
          {t("registrationWizard.stageChange.accept")}
        </Button>
      )}
    </div>
  );
}
