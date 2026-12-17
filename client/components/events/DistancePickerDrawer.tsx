import { useTranslation } from "react-i18next";
import { ChevronRight, Route } from "lucide-react";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";

export interface DistancePickerOption {
  id: number;
  /** Distance / group name, e.g. "21K". */
  title: string;
  /** Current price stage, e.g. "Preventa" (omitted for plain categories). */
  stage?: string | null;
  priceLabel: string;
  /** Short status shown instead of the chevron when the option can't be picked. */
  unavailableLabel?: string | null;
  waitlist?: boolean;
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  options: DistancePickerOption[];
  onPick: (option: DistancePickerOption) => void;
}

/**
 * "Elige tu distancia" bottom sheet for multi-distance events. Nothing is preselected:
 * the generic "Inscribirme" CTA used to land athletes on the first card (6K) and many
 * registered for the wrong distance without noticing.
 */
export default function DistancePickerDrawer({ open, onOpenChange, options, onPick }: Props) {
  const { t } = useTranslation();
  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent className="max-h-[85vh]">
        <DrawerHeader className="text-left">
          <DrawerTitle className="flex items-center gap-2 text-xl">
            <Route className="h-5 w-5 text-primary" aria-hidden />
            {t("eventDetail.distancePicker.title")}
          </DrawerTitle>
          <DrawerDescription>{t("eventDetail.distancePicker.subtitle")}</DrawerDescription>
        </DrawerHeader>
        <ul className="space-y-2 overflow-y-auto px-4 pb-8" data-testid="distance-picker">
          {options.map((opt, i) => {
            const disabled = Boolean(opt.unavailableLabel) && !opt.waitlist;
            return (
              <li
                key={opt.id}
                className="animate-in fade-in slide-in-from-bottom-2"
                style={{ animationDelay: `${i * 40}ms`, animationFillMode: "both" }}
              >
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onPick(opt)}
                  className="group flex w-full items-center gap-4 rounded-2xl border border-border bg-card px-4 py-4 text-left transition-all [@media(hover:hover)]:hover:border-primary/50 [@media(hover:hover)]:hover:bg-primary/5 active:scale-[0.99] active:border-primary/50 disabled:cursor-not-allowed disabled:opacity-55"
                >
                  <span className="flex h-12 min-w-12 items-center justify-center rounded-xl bg-primary/10 px-2 text-base font-extrabold text-primary">
                    {opt.title}
                  </span>
                  <span className="min-w-0 flex-1">
                    {opt.stage ? (
                      <span className="block text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        {opt.stage}
                      </span>
                    ) : null}
                    <span className="block text-lg font-bold text-foreground">{opt.priceLabel}</span>
                    {opt.unavailableLabel ? (
                      <span className="block text-xs text-muted-foreground">{opt.unavailableLabel}</span>
                    ) : null}
                  </span>
                  {!disabled ? (
                    <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground transition-transform [@media(hover:hover)]:group-hover:translate-x-0.5 [@media(hover:hover)]:group-hover:text-primary" aria-hidden />
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
      </DrawerContent>
    </Drawer>
  );
}
