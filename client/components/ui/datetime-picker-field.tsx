import { useMemo, useState } from "react";
import { format } from "date-fns";
import { CalendarClock, ChevronLeft } from "lucide-react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";
import { getDateFnsLocale } from "@/utils/dateLocale";
import {
  buildMinuteOptions,
  combineDateWithTime,
  parseDatetimeLocalValue,
  parseDefaultTime,
  snapMinute,
  toDatetimeLocalValue,
} from "@/utils/datetimePickerValue";
import { Button } from "@/components/ui/button";
import DateCalendar, { type DateCalendarView } from "@/components/ui/date-calendar";
import PickerShell from "@/components/ui/picker-shell";

export type DateTimeMinuteStep = 5 | 10 | 15 | 30;

export interface DateTimePickerFieldProps {
  id?: string;
  /** `YYYY-MM-DDTHH:mm` or empty */
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  placeholder?: string;
  disabled?: boolean;
  clearable?: boolean;
  invalid?: boolean;
  /** When picking a fresh date, seed this clock time (default `08:00`). */
  defaultTime?: string;
  minuteStep?: DateTimeMinuteStep;
  minDate?: Date;
  maxDate?: Date;
  /** Month the calendar opens on when nothing is selected yet (e.g. the event's month). Defaults to today. */
  defaultMonth?: Date;
  className?: string;
  triggerClassName?: string;
  showIcon?: boolean;
}

type Panel = "date" | "time";

/**
 * Staff-friendly datetime picker: pick a date, then auto-advance to interval time.
 * Desktop = popover; mobile = bottom drawer with larger touch targets.
 * Wire format stays `datetime-local` compatible for Formik + existing serializers.
 */
export default function DateTimePickerField({
  id,
  value,
  onChange,
  onBlur,
  placeholder,
  disabled = false,
  clearable = true,
  invalid = false,
  defaultTime = "08:00",
  minuteStep = 15,
  minDate,
  maxDate,
  defaultMonth,
  className,
  triggerClassName,
  showIcon = true,
}: DateTimePickerFieldProps) {
  const { t, i18n } = useTranslation();
  const locale = getDateFnsLocale(i18n.language);
  const [open, setOpen] = useState(false);
  const [panel, setPanel] = useState<Panel>("date");
  const [view, setView] = useState<DateCalendarView>("day");
  const [draftDate, setDraftDate] = useState<Date | null>(null);

  const selected = parseDatetimeLocalValue(value);
  const defaultClock = useMemo(
    () => parseDefaultTime(defaultTime),
    [defaultTime],
  );
  const minuteOptions = useMemo(
    () => buildMinuteOptions(minuteStep),
    [minuteStep],
  );

  const displayLabel =
    selected != null
      ? format(selected, "PPp", { locale })
      : (placeholder ?? t("common.dateTimePicker.placeholder"));

  const activeDate = draftDate ?? selected;
  const activeHours = selected?.getHours() ?? defaultClock.hours;
  const activeMinutes = snapMinute(
    selected?.getMinutes() ?? defaultClock.minutes,
    minuteStep,
  );

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    setView("day");
    setPanel(next && selected ? "time" : "date");
    setDraftDate(next ? selected : null);
    if (!next) onBlur?.();
  };

  const commit = (next: string, close = false) => {
    onChange(next);
    if (close) handleOpenChange(false);
  };

  const handleDateSelect = (date: Date) => {
    setDraftDate(date);
    const hours = selected?.getHours() ?? defaultClock.hours;
    const minutes = snapMinute(
      selected?.getMinutes() ?? defaultClock.minutes,
      minuteStep,
    );
    const next = combineDateWithTime(date, hours, minutes);
    onChange(next);
    setPanel("time");
  };

  const handleTimePick = (hours: number, minutes: number, close: boolean) => {
    const base = draftDate ?? selected ?? new Date();
    const next = combineDateWithTime(base, hours, minutes);
    if (close) commit(next, true);
    else onChange(next);
  };

  const hourOptions = useMemo(
    () => Array.from({ length: 24 }, (_, h) => h),
    [],
  );

  return (
    <PickerShell
      id={id}
      open={open}
      onOpenChange={handleOpenChange}
      label={displayLabel}
      hasValue={selected != null}
      onClear={clearable ? () => onChange("") : undefined}
      icon={showIcon ? CalendarClock : undefined}
      disabled={disabled}
      invalid={invalid}
      triggerClassName={cn("rounded-md sm:h-9", triggerClassName, className)}
      title={t(panel === "date" ? "common.dateTimePicker.pickDate" : "common.dateTimePicker.pickTime")}
      // The time panel shows the full committed value (date + chosen hour), not the bare picked day.
      subtitle={
        activeDate
          ? panel === "time"
            ? format(selected ?? activeDate, "PPp", { locale })
            : format(activeDate, "PPP", { locale })
          : undefined
      }
      headerAction={
        panel === "time" ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-11 shrink-0 touch-manipulation text-xs md:h-8"
            onClick={() => {
              setView("day");
              setPanel("date");
            }}
          >
            <ChevronLeft className="mr-1 h-3.5 w-3.5" />
            {t("common.dateTimePicker.changeDate")}
          </Button>
        ) : undefined
      }
    >
      {panel === "date" ? (
        <DateCalendar
          selected={activeDate ?? undefined}
          onSelect={handleDateSelect}
          initialMonth={defaultMonth}
          min={minDate}
          max={maxDate}
          view={view}
          onViewChange={setView}
        />
      ) : (
        <div className="space-y-4 p-3 md:space-y-3">
          <div>
            <p className="mb-2 text-xs font-semibold text-muted-foreground md:mb-1.5">
              {t("common.dateTimePicker.hour")}
            </p>
            <div className="grid grid-cols-6 gap-1.5 md:gap-1">
              {hourOptions.map((h) => {
                const active = h === activeHours;
                return (
                  <button
                    key={h}
                    type="button"
                    aria-pressed={active}
                    className={cn(
                      "min-h-11 rounded-md text-sm font-medium tabular-nums transition-colors touch-manipulation md:min-h-8 md:h-8 md:text-xs",
                      active
                        ? "bg-primary text-primary-foreground"
                        : "bg-muted/50 text-foreground hover:bg-muted active:bg-muted",
                    )}
                    onClick={() => handleTimePick(h, activeMinutes, false)}
                  >
                    {String(h).padStart(2, "0")}
                  </button>
                );
              })}
            </div>
          </div>
          <div>
            <p className="mb-2 text-xs font-semibold text-muted-foreground md:mb-1.5">
              {t("common.dateTimePicker.minute", { step: minuteStep })}
            </p>
            <div className="grid grid-cols-4 gap-1.5 md:gap-1">
              {minuteOptions.map((m) => {
                const active = m === activeMinutes;
                return (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={active}
                    className={cn(
                      "min-h-12 rounded-md text-base font-semibold tabular-nums transition-colors touch-manipulation md:min-h-9 md:h-9 md:text-sm",
                      active
                        ? "bg-primary text-primary-foreground"
                        : "bg-muted/50 text-foreground hover:bg-muted active:bg-muted",
                    )}
                    onClick={() => handleTimePick(activeHours, m, true)}
                  >
                    :{String(m).padStart(2, "0")}
                  </button>
                );
              })}
            </div>
          </div>
          {/* "Listo" confirms the picked date/time; "now" is a secondary shortcut so it's never mistaken for "accept". */}
          <Button
            type="button"
            size="sm"
            className="h-11 w-full touch-manipulation md:h-9"
            onClick={() =>
              commit(
                combineDateWithTime(
                  draftDate ?? selected ?? new Date(),
                  activeHours,
                  activeMinutes,
                ),
                true,
              )
            }
          >
            {t("common.dateTimePicker.done")}
          </Button>
          <button
            type="button"
            className="mx-auto block min-h-9 touch-manipulation text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline md:min-h-0"
            onClick={() => {
              const now = new Date();
              const snapped = snapMinute(now.getMinutes(), minuteStep);
              commit(
                toDatetimeLocalValue(
                  new Date(
                    now.getFullYear(),
                    now.getMonth(),
                    now.getDate(),
                    now.getHours(),
                    snapped,
                    0,
                    0,
                  ),
                ),
                true,
              );
            }}
          >
            {t("common.dateTimePicker.useNow")}
          </button>
        </div>
      )}
    </PickerShell>
  );
}
