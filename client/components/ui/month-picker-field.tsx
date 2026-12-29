import { useMemo, useState } from "react";
import { format } from "date-fns";
import { CalendarDays } from "lucide-react";
import { useTranslation } from "react-i18next";

import { getDateFnsLocale } from "@/utils/dateLocale";
import { parseIsoDate, toIsoDate } from "@/utils/datePickerValue";
import DateCalendar, { type DateCalendarView } from "@/components/ui/date-calendar";
import PickerShell, { usePickerOpen } from "@/components/ui/picker-shell";

interface MonthPickerFieldProps {
  id?: string;
  /** `YYYY-MM` or empty */
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  /** First month allowed, `YYYY-MM` */
  min?: string;
  invalid?: boolean;
  triggerClassName?: string;
}

/** Replaces `<input type="month">`, which Firefox and desktop Safari show as a plain text box. */
export default function MonthPickerField({
  id,
  value,
  onChange,
  onBlur,
  min,
  invalid,
  triggerClassName,
}: MonthPickerFieldProps) {
  const { t, i18n } = useTranslation();
  const locale = getDateFnsLocale(i18n.language);
  const { open, onOpenChange } = usePickerOpen(onBlur);
  const [view, setView] = useState<DateCalendarView>("month");
  const selected = parseIsoDate(value ? `${value}-01` : "");
  const minDate = useMemo(() => parseIsoDate(min ? `${min}-01` : ""), [min]);

  return (
    <PickerShell
      id={id}
      open={open}
      onOpenChange={(next) => {
        if (next) setView("month");
        onOpenChange(next);
      }}
      label={selected ? format(selected, "LLLL yyyy", { locale }) : t("common.datePicker.pickMonth")}
      hasValue={Boolean(selected)}
      onClear={() => onChange("")}
      icon={CalendarDays}
      invalid={invalid}
      triggerClassName={triggerClassName}
      title={t(view === "year" ? "common.datePicker.pickYear" : "common.datePicker.pickMonth")}
    >
      <DateCalendar
        granularity="month"
        selected={selected}
        onSelect={(date) => {
          onChange(toIsoDate(date).slice(0, 7));
          onOpenChange(false);
        }}
        min={minDate}
        view={view}
        onViewChange={setView}
      />
    </PickerShell>
  );
}
