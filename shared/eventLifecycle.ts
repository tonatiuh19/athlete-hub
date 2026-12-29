/**
 * Pure helpers for event day end + registration/listing lifecycle.
 * Event day ends at 23:59:59.999 UTC on the calendar day of end_date (or start_date).
 */

export function getEventLifecycleEndMs(
  startDate: string | Date,
  endDate?: string | Date | null,
): number {
  const raw = endDate ?? startDate;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return Number.POSITIVE_INFINITY;
  return Date.UTC(
    d.getUTCFullYear(),
    d.getUTCMonth(),
    d.getUTCDate(),
    23,
    59,
    59,
    999,
  );
}

export function hasEventDayPassed(
  startDate: string | Date,
  endDate?: string | Date | null,
  nowMs: number = Date.now(),
): boolean {
  return nowMs > getEventLifecycleEndMs(startDate, endDate);
}

export type RegistrationWindowRow = {
  registration_opens_at?: Date | string | null;
  registration_closes_at?: Date | string | null;
  start_date?: Date | string | null;
  end_date?: Date | string | null;
};

/** Effective open = latest opens_at; effective close = earliest closes_at across event + category. */
export function getRegistrationWindowError(
  event: RegistrationWindowRow,
  category: RegistrationWindowRow,
  nowMs: number = Date.now(),
): { error: string; code: string } | null {
  const openTimes: number[] = [];
  const closeTimes: number[] = [];

  for (const row of [event, category]) {
    if (row.registration_opens_at) {
      openTimes.push(new Date(row.registration_opens_at as string).getTime());
    }
    if (row.registration_closes_at) {
      closeTimes.push(new Date(row.registration_closes_at as string).getTime());
    }
  }

  const effectiveOpen = openTimes.length ? Math.max(...openTimes) : null;
  const effectiveClose = closeTimes.length ? Math.min(...closeTimes) : null;

  if (effectiveOpen != null && nowMs < effectiveOpen) {
    return {
      error: "Registration has not opened yet",
      code: "registration_not_open",
    };
  }
  if (effectiveClose != null && nowMs > effectiveClose) {
    return { error: "Registration has closed", code: "registration_closed" };
  }

  if (event.start_date && hasEventDayPassed(event.start_date, event.end_date ?? null, nowMs)) {
    return {
      error: "Registration has closed — this event has already taken place",
      code: "registration_closed_event_passed",
    };
  }
  return null;
}

/**
 * Window check for money that has ALREADY been paid. The closing date applies to when the runner
 * pressed Pay (`payStartedAt`, recorded by the server), not to when the money arrived: a bank can
 * take minutes to approve a card and OXXO / SPEI cash lands days later. OXXO / SPEI rows from
 * before that was recorded fall back to when the checkout was created. Anything else (no record,
 * stage not open, event already held) keeps the normal rule.
 */
export function getPaidRegistrationWindowError(
  event: RegistrationWindowRow,
  category: RegistrationWindowRow,
  payment: {
    methodType: string | null | undefined;
    startedAt: Date | string | null | undefined;
    payStartedAt?: Date | string | null;
  },
  nowMs: number = Date.now(),
): { error: string; code: string } | null {
  const err = getRegistrationWindowError(event, category, nowMs);
  if (err?.code !== "registration_closed") return err;
  const isAsync = payment.methodType === "oxxo" || payment.methodType === "spei";
  const started = payment.payStartedAt ?? (isAsync ? payment.startedAt : null);
  const startedMs = started ? new Date(started).getTime() : NaN;
  if (!Number.isFinite(startedMs)) return err;
  if (getRegistrationWindowError(event, category, startedMs)?.code === "registration_closed") {
    return err;
  }
  // The closing date no longer applies, but an event that already took place still does.
  return getRegistrationWindowError(
    { ...event, registration_closes_at: null },
    { ...category, registration_closes_at: null },
    nowMs,
  );
}

export type CategoryWindowStatus = "open" | "not_open" | "closed";

/**
 * A category's own sales window (e.g. a "Preventa" stage), ignoring the event-level window.
 * Uses the same rule as checkout (getRegistrationWindowError), so the UI never offers a
 * category the API would reject with registration_not_open / registration_closed.
 */
export function getCategoryWindowStatus(
  category: Pick<RegistrationWindowRow, "registration_opens_at" | "registration_closes_at">,
  nowMs: number = Date.now(),
): CategoryWindowStatus {
  const err = getRegistrationWindowError({}, category, nowMs);
  if (!err) return "open";
  return err.code === "registration_not_open" ? "not_open" : "closed";
}

/**
 * Categories whose price still applies ("from" prices, SEO offers): drops closed price stages,
 * falling back to all when every category has closed. Mirrors MARKETPLACE_MIN_PRICE_JOIN_SQL.
 */
export function categoriesForFromPrice<
  T extends Pick<RegistrationWindowRow, "registration_opens_at" | "registration_closes_at">,
>(categories: T[], nowMs: number = Date.now()): T[] {
  const live = categories.filter((c) => getCategoryWindowStatus(c, nowMs) !== "closed");
  return live.length ? live : categories;
}

/** `error` set = invalid input; otherwise `value` (undefined = untouched, null = clear). */
export interface CategoryWindowParse {
  error?: string;
  value?: string | null;
}

/**
 * Normalize an incoming category stage bound (ISO instant from the staff form) to the
 * UTC `YYYY-MM-DD HH:MM:SS` DATETIME the pool (+00:00) stores. `undefined` = untouched,
 * empty/null = clear. Offsets are honored, so `…T00:00-05:00` lands at 05:00 UTC.
 */
export function parseCategoryWindowBound(raw: unknown): CategoryWindowParse {
  if (raw === undefined) return { value: undefined };
  if (raw === null || String(raw).trim() === "") return { value: null };
  const text = String(raw).trim();
  const hasZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(text);
  const ms = Date.parse(hasZone ? text : `${text.replace(" ", "T")}Z`);
  if (!Number.isFinite(ms)) return { error: "invalid registration window date" };
  return { value: new Date(ms).toISOString().slice(0, 19).replace("T", " ") };
}

/** Validate a category's opens/closes pair (UTC DATETIME strings or null). */
export function categoryWindowOrderError(
  opens: string | null | undefined,
  closes: string | null | undefined,
): string | null {
  if (opens && closes && opens >= closes) {
    return "registration_opens_at must be before registration_closes_at";
  }
  return null;
}
