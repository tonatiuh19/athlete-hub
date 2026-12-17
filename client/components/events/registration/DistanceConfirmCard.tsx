import { useTranslation } from "react-i18next";
import { Route } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";

interface Props {
  distance: string;
  stage?: string | null;
  confirmed: boolean;
  onConfirmedChange: (confirmed: boolean) => void;
  onChange?: () => void;
  disabled?: boolean;
}

/**
 * Checkout guard for multi-distance events: the chosen distance is shown big, with a
 * "Cambiar" link and a required confirmation before payment (wrong-distance purchases
 * otherwise end in refunds).
 */
export default function DistanceConfirmCard({
  distance,
  stage,
  confirmed,
  onConfirmedChange,
  onChange,
  disabled,
}: Props) {
  const { t } = useTranslation();
  return (
    <div
      data-testid="distance-confirm"
      className={`rounded-2xl border-2 p-4 transition-colors ${
        confirmed ? "border-accent/60 bg-accent/5" : "border-primary/50 bg-primary/5"
      }`}
    >
      <div className="flex items-center gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
          <Route className="h-5 w-5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {t("eventDetail.distancePicker.yourDistance")}
          </p>
          <p className="text-2xl font-extrabold leading-tight text-foreground">
            {distance}
            {stage ? (
              <span className="ml-2 align-middle text-sm font-semibold text-muted-foreground">{stage}</span>
            ) : null}
          </p>
        </div>
        {onChange && !disabled ? (
          <button
            type="button"
            onClick={onChange}
            className="shrink-0 rounded-lg px-3 py-2 text-sm font-semibold text-primary hover:bg-primary/10"
          >
            {t("eventDetail.distancePicker.change")}
          </button>
        ) : null}
      </div>
      <label className="mt-3 flex cursor-pointer items-start gap-3 rounded-xl bg-card px-3 py-3">
        <Checkbox
          checked={confirmed}
          disabled={disabled}
          onCheckedChange={(v) => onConfirmedChange(v === true)}
          className="mt-0.5"
          aria-describedby="distance-confirm-hint"
        />
        <span>
          <span className="block text-sm font-semibold text-foreground">
            {t("eventDetail.distancePicker.confirmLabel", { distance })}
          </span>
          <span id="distance-confirm-hint" className="block text-xs text-muted-foreground">
            {t("eventDetail.distancePicker.confirmHint")}
          </span>
        </span>
      </label>
    </div>
  );
}
