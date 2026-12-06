import { useRef, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface SegmentedChoiceOption<T extends string> {
  value: T;
  label: ReactNode;
  icon?: ReactNode;
}

interface SegmentedChoiceProps<T extends string> {
  id?: string;
  /** Accessible name when there is no visible <Label htmlFor>. */
  "aria-label"?: string;
  "aria-labelledby"?: string;
  value: T | "" | null | undefined;
  options: SegmentedChoiceOption<T>[];
  onChange: (value: T) => void;
  invalid?: boolean;
  className?: string;
}

/**
 * Single-choice pill toggle (radiogroup semantics, arrow-key navigation).
 * Faster than a dropdown for 2–3 options on phones.
 */
export default function SegmentedChoice<T extends string>({
  id,
  value,
  options,
  onChange,
  invalid = false,
  className,
  ...aria
}: SegmentedChoiceProps<T>) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const delta = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!delta) return;
    e.preventDefault();
    const next = (index + delta + options.length) % options.length;
    onChange(options[next].value);
    refs.current[next]?.focus();
  };

  const selectedIndex = options.findIndex((o) => o.value === value);

  return (
    <div
      id={id}
      role="radiogroup"
      aria-invalid={invalid || undefined}
      {...aria}
      className={cn(
        "grid gap-1 rounded-xl border bg-muted/40 p-1",
        invalid ? "border-destructive" : "border-border",
        className,
      )}
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      {options.map((opt, i) => {
        const selected = opt.value === value;
        return (
          <button
            key={opt.value}
            ref={(node) => {
              refs.current[i] = node;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            // Roving tab stop: selected (or first) option is focusable.
            tabIndex={selected || (selectedIndex === -1 && i === 0) ? 0 : -1}
            onClick={() => onChange(opt.value)}
            onKeyDown={(e) => onKeyDown(e, i)}
            className={cn(
              "inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition-all duration-200",
              "outline-none focus-visible:ring-2 focus-visible:ring-ring",
              selected
                ? "bg-background text-foreground shadow-sm ring-1 ring-primary/40"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {opt.icon}
            <span className="truncate">{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
