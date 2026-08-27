import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type ToggleRowProps = {
  id?: string;
  label: ReactNode;
  description?: ReactNode;
  control: ReactNode;
  className?: string;
};

/**
 * Single-line policy toggle: label left, control right.
 */
export default function ToggleRow({
  id,
  label,
  description,
  control,
  className,
}: ToggleRowProps) {
  return (
    <div
      id={id}
      className={cn(
        "flex items-start justify-between gap-3 rounded-md border border-border/60 bg-muted/15 px-2.5 py-2",
        className,
      )}
    >
      <div className="min-w-0 space-y-0.5">
        <p className="text-xs font-medium text-foreground">{label}</p>
        {description ? (
          <p className="text-[11px] leading-snug text-muted-foreground">
            {description}
          </p>
        ) : null}
      </div>
      <div className="shrink-0 pt-0.5">{control}</div>
    </div>
  );
}
