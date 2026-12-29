import * as React from "react";
import { DayPicker, getDefaultClassNames } from "react-day-picker";

import { cn } from "@/lib/utils";

export type CalendarProps = React.ComponentProps<typeof DayPicker>;

/**
 * Month grid of days. Navigation lives in `DateCalendar`, so the caption is only read by screen
 * readers. All styling is here: the library's own stylesheet is not loaded on purpose (it caps the
 * width, which pushed the grid off center, and paints it blue). A real fixed table (not flex rows) keeps the 7 columns equal and centered everywhere.
 */
function Calendar({ className, classNames, ...props }: CalendarProps) {
  const defaults = getDefaultClassNames();
  return (
    <DayPicker
      hideNavigation
      showOutsideDays={false}
      fixedWeeks
      className={cn("w-full", className)}
      classNames={{
        root: defaults.root,
        months: cn("w-full", defaults.months),
        month: cn("w-full", defaults.month),
        month_caption: "sr-only",
        month_grid: cn("w-full table-fixed border-collapse", defaults.month_grid),
        weekdays: defaults.weekdays,
        weekday: cn(
          "h-8 p-0 text-center align-middle text-xs font-medium uppercase text-muted-foreground",
          defaults.weekday,
        ),
        week: defaults.week,
        day: cn("h-[var(--cell-size)] p-0 text-center align-middle", defaults.day),
        day_button: cn(
          "mx-auto flex size-[calc(var(--cell-size)-2px)] max-w-full items-center justify-center rounded-full text-sm tabular-nums transition-colors touch-manipulation",
          "md:hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50",
          "disabled:pointer-events-none",
          defaults.day_button,
        ),
        selected: cn(
          "[&>button]:bg-primary [&>button]:font-semibold [&>button]:text-primary-foreground md:[&>button]:hover:bg-primary",
          defaults.selected,
        ),
        today: cn("[&:not([aria-selected=true])>button]:font-bold [&:not([aria-selected=true])>button]:text-primary", defaults.today),
        outside: cn("text-muted-foreground/35", defaults.outside),
        disabled: cn("text-muted-foreground opacity-35", defaults.disabled),
        hidden: cn("invisible", defaults.hidden),
        ...classNames,
      }}
      {...props}
    />
  );
}
Calendar.displayName = "Calendar";

export { Calendar };
