import { CreditCard, Landmark, Loader2, Store } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { PaymentMethodKey } from "@shared/feePlans";
import { cn } from "@/lib/utils";
import { formatPriceMxn } from "@/utils/eventFormat";

const ICONS: Record<PaymentMethodKey, typeof CreditCard> = {
  card: CreditCard,
  oxxo: Store,
  spei: Landmark,
};

interface CheckoutPaymentMethodSelectorProps {
  methods: PaymentMethodKey[];
  selected: PaymentMethodKey;
  /** Athlete total per method (fees differ per method). */
  totalsCents: Partial<Record<PaymentMethodKey, number>>;
  loading?: boolean;
  disabled?: boolean;
  onSelect: (method: PaymentMethodKey) => void;
}

/** Card / OXXO / SPEI picker — each option shows its own total (processor fees differ). */
export default function CheckoutPaymentMethodSelector({
  methods,
  selected,
  totalsCents,
  loading,
  disabled,
  onSelect,
}: CheckoutPaymentMethodSelectorProps) {
  const { t, i18n } = useTranslation();
  return (
    <div className="space-y-2 rounded-xl border border-border/70 bg-muted/15 p-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-sm font-semibold text-foreground">
            {t("registrationWizard.paymentMethod.title")}
          </p>
          <p className="text-xs text-muted-foreground mt-0.5">
            {t("registrationWizard.paymentMethod.hint")}
          </p>
        </div>
        {loading ? <Loader2 className="h-4 w-4 animate-spin text-muted-foreground shrink-0" /> : null}
      </div>
      <div
        role="radiogroup"
        aria-label={t("registrationWizard.paymentMethod.title")}
        className="grid gap-2"
        style={{ gridTemplateColumns: `repeat(${methods.length}, minmax(0, 1fr))` }}
      >
        {methods.map((m) => {
          const Icon = ICONS[m];
          const active = selected === m;
          const total = totalsCents[m];
          return (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={disabled || loading}
              onClick={() => onSelect(m)}
              className={cn(
                "flex flex-col items-start gap-1 rounded-lg border px-2.5 py-2 text-left transition-all",
                "disabled:opacity-60 disabled:pointer-events-none active:scale-[0.98]",
                active
                  ? "border-primary bg-primary/10 shadow-sm"
                  : "border-border/70 bg-background hover:border-primary/40",
              )}
            >
              <span className="flex items-center gap-1.5 text-xs font-semibold">
                <Icon className={cn("h-4 w-4", active ? "text-primary" : "text-muted-foreground")} />
                {t(`feeCalculator.methods.${m}`)}
              </span>
              {total != null ? (
                <span className="text-[11px] text-muted-foreground tabular-nums">
                  {formatPriceMxn(total, i18n.language)}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
      {selected !== "card" ? (
        <p className="text-[11px] text-muted-foreground leading-relaxed">
          {t(`registrationWizard.paymentMethod.asyncNote.${selected}`)}
        </p>
      ) : null}
    </div>
  );
}
