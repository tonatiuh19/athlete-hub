import { useMemo, useState } from "react";
import { format, startOfDay, subYears } from "date-fns";
import { CalendarDays } from "lucide-react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";
import { getDateFnsLocale } from "@/utils/dateLocale";
import { parseIsoDate, toIsoDate } from "@/utils/datePickerValue";
import DateCalendar, { type DateCalendarView } from "@/components/ui/date-calendar";
import PickerShell, { usePickerOpen } from "@/components/ui/picker-shell";

export type DatePickerVariant = "default" | "birthDate";

export interface DatePickerFieldProps {
  id?: string;
  /** `YYYY-MM-DD` or empty */
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  placeholder?: string;
  disabled?: boolean;
  /** birthDate asks year → month → day and only allows the last 100 years. */
  variant?: DatePickerVariant;
  minDate?: Date;
  maxDate?: Date;
  className?: string;
  triggerClassName?: string;
  /** Show calendar icon inside trigger */
  showIcon?: boolean;
  /** Highlight trigger as invalid */
  invalid?: boolean;
  clearable?: boolean;
}

export default function DatePickerField({
  id,
  value,
  onChange,
  onBlur,
  placeholder,
  disabled = false,
  variant = "default",
  minDate,
  maxDate,
  className,
  triggerClassName,
  showIcon = true,
  invalid = false,
  clearable = true,
}: DatePickerFieldProps) {
  const { t, i18n } = useTranslation();
  const locale = getDateFnsLocale(i18n.language);
  const { open, onOpenChange } = usePickerOpen(onBlur);
  const today = useMemo(() => startOfDay(new Date()), []);
  const selected = parseIsoDate(value);
  const isBirthDate = variant === "birthDate";
  const guided = isBirthDate && !selected;
  const [view, setView] = useState<DateCalendarView>("day");

  const min = useMemo(
    () => minDate ?? (isBirthDate ? subYears(today, 100) : undefined),
    [minDate, isBirthDate, today],
  );
  const max = maxDate ?? (isBirthDate ? today : undefined);
  const step = t(`common.datePicker.${view === "year" ? "pickYear" : view === "month" ? "pickMonth" : "pickDay"}`);

  return (
    <PickerShell
      id={id}
      open={open}
      onOpenChange={(next) => {
        if (next) setView(guided ? "year" : "day");
        onOpenChange(next);
      }}
      label={
        selected
          ? format(selected, "PP", { locale })
          : (placeholder ?? t(isBirthDate ? "common.datePicker.birthPlaceholder" : "common.datePicker.placeholder"))
      }
      hasValue={Boolean(selected)}
      onClear={clearable ? () => onChange("") : undefined}
      icon={showIcon ? CalendarDays : undefined}
      disabled={disabled}
      invalid={invalid}
      triggerClassName={cn(showIcon ? "h-12" : "sm:h-10", triggerClassName, className)}
      title={isBirthDate ? t("auth.athlete.dobLabel") : t("common.datePicker.pickDate")}
      subtitle={isBirthDate ? step : undefined}
    >
      <DateCalendar
        selected={selected}
        onSelect={(date) => {
          onChange(toIsoDate(date));
          onOpenChange(false);
        }}
        initialMonth={isBirthDate ? subYears(today, 28) : today}
        min={min}
        max={max}
        guided={guided}
        newestYearFirst={isBirthDate}
        view={view}
        onViewChange={setView}
      />
    </PickerShell>
  );
}
