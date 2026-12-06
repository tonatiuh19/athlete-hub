import { useTranslation } from "react-i18next";
import { formatEventDateTimeRange } from "@/utils/eventDateDisplay";
import { cn } from "@/lib/utils";

export interface EventScheduleWaveItem {
  key: string | number;
  name: string;
  starts_at: string;
  capacity?: number | null;
  /** Omitted in staff previews (no live counts yet). */
  registered_count?: number;
}

/** Start waves (oleadas) with their start time (in the event's time zone). */
export default function EventScheduleWavesList({
  waves,
  timeZone,
  className,
}: {
  waves: EventScheduleWaveItem[];
  /** IANA zone of the event (e.g. America/Mexico_City). */
  timeZone?: string | null;
  className?: string;
}) {
  const { i18n } = useTranslation();
  if (waves.length === 0) return null;
  return (
    <div className={cn("space-y-3", className)}>
      {waves.map((wave) => (
        <div
          key={wave.key}
          className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card/40 p-4"
        >
          <div className="min-w-0">
            <p className="font-semibold text-foreground break-words">{wave.name}</p>
            <p className="text-sm text-muted-foreground">
              {formatEventDateTimeRange(wave.starts_at, undefined, i18n.language, timeZone ?? undefined)}
            </p>
          </div>
          {wave.registered_count != null || wave.capacity ? (
            <p className="shrink-0 whitespace-nowrap text-sm text-muted-foreground">
              {wave.registered_count ?? 0}
              {wave.capacity ? ` / ${wave.capacity}` : ""}
            </p>
          ) : null}
        </div>
      ))}
    </div>
  );
}
