import * as React from "react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/** Input with an inline unit before or after the value, e.g. "$ 100" or "20 %". */
const AffixInput = React.forwardRef<
  HTMLInputElement,
  React.ComponentProps<typeof Input> & { prefix?: React.ReactNode; suffix?: React.ReactNode }
>(({ prefix, suffix, className, ...props }, ref) => (
  <div className="relative">
    {prefix ? (
      <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-muted-foreground">
        {prefix}
      </span>
    ) : null}
    <Input ref={ref} className={cn(prefix && "pl-7", suffix && "pr-14", className)} {...props} />
    {suffix ? (
      <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs font-medium text-muted-foreground">
        {suffix}
      </span>
    ) : null}
  </div>
));
AffixInput.displayName = "AffixInput";

export { AffixInput };
