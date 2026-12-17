export interface DailyRegistrationCount {
  /** Calendar day (YYYY-MM-DD) in the event's time zone. */
  date: string;
  count: number;
}

/** YYYY-MM-DD of an instant in `timeZone` (falls back to UTC on an unknown zone). */
export function dayKeyInZone(instant: Date, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(instant);
  } catch {
    return instant.toISOString().slice(0, 10);
  }
}

/** Groups hourly UTC buckets into event-local days, sorted ascending. */
export function bucketDailyRegistrations(
  hourly: Array<{ hour_utc: string; count: number }>,
  timeZone: string,
): DailyRegistrationCount[] {
  const byDay = new Map<string, number>();
  for (const row of hourly) {
    const instant = new Date(`${row.hour_utc.replace(" ", "T")}Z`);
    if (Number.isNaN(instant.getTime())) continue;
    const key = dayKeyInZone(instant, timeZone);
    byDay.set(key, (byDay.get(key) ?? 0) + Number(row.count || 0));
  }
  return [...byDay.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([date, count]) => ({ date, count }));
}

/** Last `days` calendar days ending at `today` (inclusive), zero-filled. */
export function fillDailySeries(
  series: DailyRegistrationCount[],
  today: string,
  days: number,
): DailyRegistrationCount[] {
  const counts = new Map(series.map((d) => [d.date, d.count]));
  const end = new Date(`${today}T00:00:00Z`);
  const out: DailyRegistrationCount[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(end.getTime() - i * 86_400_000).toISOString().slice(0, 10);
    out.push({ date: d, count: counts.get(d) ?? 0 });
  }
  return out;
}
