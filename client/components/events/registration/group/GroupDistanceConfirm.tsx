import { useTranslation } from "react-i18next";
import { Route } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";

interface Props {
  confirmed: boolean;
  onConfirmedChange: (confirmed: boolean) => void;
  disabled?: boolean;
}

/**
 * Group/family checkout guard for multi-distance events: one required confirmation that every
 * participant's distance (shown as a badge on each line above) is the intended one.
 */
export default function GroupDistanceConfirm({ confirmed, onConfirmedChange, disabled }: Props) {
  const { t } = useTranslation();
  return (
    <label
      data-testid="group-distance-confirm"
      className={`flex cursor-pointer items-start gap-3 rounded-2xl border-2 p-4 transition-colors ${
        confirmed ? "border-accent/60 bg-accent/5" : "border-primary/50 bg-primary/5"
      }`}
    >
      <Checkbox
        checked={confirmed}
        disabled={disabled}
        onCheckedChange={(v) => onConfirmedChange(v === true)}
        className="mt-0.5"
        aria-describedby="group-distance-confirm-hint"
      />
      <span className="flex-1">
        <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
          <Route className="h-4 w-4 text-primary" aria-hidden />
          {t("groupRegistration.distanceConfirm.label")}
        </span>
        <span id="group-distance-confirm-hint" className="mt-0.5 block text-xs text-muted-foreground">
          {t("eventDetail.distancePicker.confirmHint")}
        </span>
      </span>
    </label>
  );
}
