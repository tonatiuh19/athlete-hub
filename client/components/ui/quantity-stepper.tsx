import { Minus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface QuantityStepperProps {
  id?: string;
  value: number;
  min?: number;
  max: number;
  onChange: (value: number) => void;
  decreaseLabel: string;
  increaseLabel: string;
  /** Text next to the number, e.g. "personas". */
  unitLabel?: string;
  className?: string;
}

/** Large touch-friendly − value + control (mobile-first). */
export default function QuantityStepper({
  id,
  value,
  min = 1,
  max,
  onChange,
  decreaseLabel,
  increaseLabel,
  unitLabel,
  className,
}: QuantityStepperProps) {
  const set = (next: number) => onChange(Math.min(max, Math.max(min, next)));

  return (
    <div
      className={cn(
        "flex items-center justify-between gap-3 rounded-2xl border border-border bg-card p-2",
        className,
      )}
    >
      <Button
        type="button"
        variant="outline"
        size="icon"
        className="h-12 w-12 rounded-xl"
        onClick={() => set(value - 1)}
        disabled={value <= min}
        aria-label={decreaseLabel}
        aria-controls={id}
      >
        <Minus className="h-5 w-5" />
      </Button>
      <output
        id={id}
        aria-live="polite"
        className="flex min-w-0 flex-1 items-baseline justify-center gap-1.5"
      >
        <span
          key={value}
          className="text-3xl font-bold tabular-nums text-foreground animate-in fade-in-0 zoom-in-95 duration-200"
        >
          {value}
        </span>
        {unitLabel ? <span className="text-sm text-muted-foreground">{unitLabel}</span> : null}
      </output>
      <Button
        type="button"
        variant="outline"
        size="icon"
        className="h-12 w-12 rounded-xl"
        onClick={() => set(value + 1)}
        disabled={value >= max}
        aria-label={increaseLabel}
        aria-controls={id}
      >
        <Plus className="h-5 w-5" />
      </Button>
    </div>
  );
}
