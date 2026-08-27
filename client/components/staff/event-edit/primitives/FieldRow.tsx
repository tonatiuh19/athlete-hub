import type { ReactNode } from "react";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

export type FieldRowProps = {
  id?: string;
  label: ReactNode;
  children: ReactNode;
  error?: ReactNode;
  hint?: ReactNode;
  /** Span full width in a 2-col grid parent. */
  fullWidth?: boolean;
  className?: string;
  required?: boolean;
  /** Stack label above control (default). Use `inline` for label|control on sm+. */
  layout?: "stack" | "inline";
};

/**
 * Compact labeled control — text-xs label, h-9-friendly controls, tight gaps.
 */
export default function FieldRow({
  id,
  label,
  children,
  error,
  hint,
  fullWidth,
  className,
  required,
  layout = "stack",
}: FieldRowProps) {
  return (
    <div
      className={cn(
        layout === "inline"
          ? "grid gap-1.5 sm:grid-cols-[minmax(7.5rem,10rem)_minmax(0,1fr)] sm:items-start sm:gap-3"
          : "space-y-1",
        fullWidth && "sm:col-span-2",
        className,
      )}
    >
      <Label
        htmlFor={id}
        className="text-xs font-medium text-muted-foreground leading-none pt-0.5"
      >
        {label}
        {required ? <span className="text-destructive ml-0.5">*</span> : null}
      </Label>
      <div className="min-w-0 space-y-1">
        {children}
        {error ? (
          <p className="text-[11px] text-destructive leading-snug">{error}</p>
        ) : hint ? (
          <p className="text-[11px] text-muted-foreground leading-snug">{hint}</p>
        ) : null}
      </div>
    </div>
  );
}
