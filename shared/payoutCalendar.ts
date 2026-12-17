/**
 * Deposit calendar for an organizer's Stripe Connect account ("Configurar cobros → Calendario de
 * depósitos"). Built from Stripe's own numbers so it matches the "Cobros y saldo" widget:
 *   - past and in-flight deposits are real Stripe payouts (exact arrival date)
 *   - upcoming deposits are the pending balance grouped by the day each payment becomes available
 *     (Stripe's `available_on`), moved to the next payout day of the account's schedule
 * Pure functions only: the server fetches, this file shapes.
 */
import { dayKeyInZone } from "./dailyRegistrations.js";

export const PAYOUT_CALENDAR_TIMEZONE = "America/Mexico_City";

export type PayoutInterval = "daily" | "weekly" | "monthly" | "manual";

export interface PayoutScheduleInfo {
  interval: PayoutInterval;
  /** Days Stripe holds a payment before it can be paid out. */
  delay_days: number;
  /** For weekly payouts, e.g. "monday". */
  weekly_anchor: string | null;
  /** For monthly payouts, day of month 1–31. */
  monthly_anchor: number | null;
}

export type PayoutDayStatus = "paid" | "in_transit" | "failed" | "estimated" | "unscheduled";

export interface PayoutDayEvent {
  event_id: number | null;
  /** null when the money is not from an event payment (refund, adjustment, unmatched). */
  title: string | null;
  amount_cents: number;
}

export interface PayoutCalendarDay {
  /** YYYY-MM-DD in the organizer's time zone; "" for unscheduled (manual payouts). */
  date: string;
  status: PayoutDayStatus;
  amount_cents: number;
  events: PayoutDayEvent[];
}

export interface PayoutCalendarResponse {
  /** false when the organizer has no Stripe account linked or uses another payout rail. */
  available: boolean;
  reason?: "no_account" | "other_rail" | "stripe_unavailable";
  currency: string;
  timezone: string;
  schedule: PayoutScheduleInfo | null;
  days: PayoutCalendarDay[];
  totals: {
    /** Pending + available, not yet in a payout. */
    upcoming_cents: number;
    in_transit_cents: number;
    /** Deposited in the last 90 days. */
    paid_cents: number;
  };
  generated_at: string;
}

/** One pending/available Stripe balance transaction on the connected account. */
export interface PendingFunds {
  /** Unix seconds (Stripe `available_on`). */
  available_on: number;
  net_cents: number;
  event_id: number | null;
  title: string | null;
}

export interface PayoutRow {
  /** Unix seconds (Stripe `arrival_date`). */
  arrival_date: number;
  amount_cents: number;
  status: string;
  events: PayoutDayEvent[];
}

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

function addDays(key: string, n: number): string {
  const d = new Date(`${key}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * Day the money is paid out under the account's schedule. Daily: the day it becomes available.
 * Weekly/monthly: the next anchor on or after that day. Manual: never (organizer requests it).
 */
export function projectPayoutDate(availableKey: string, schedule: PayoutScheduleInfo | null, todayKey: string): string | null {
  const start = availableKey < todayKey ? todayKey : availableKey;
  if (!schedule || schedule.interval === "daily") return start;
  if (schedule.interval === "manual") return null;
  if (schedule.interval === "weekly") {
    const target = WEEKDAYS.indexOf((schedule.weekly_anchor ?? "monday").toLowerCase());
    const dow = new Date(`${start}T00:00:00Z`).getUTCDay();
    return addDays(start, ((target < 0 ? 1 : target) - dow + 7) % 7);
  }
  // monthly: anchor day, clamped to the month's last day
  const anchor = Math.min(31, Math.max(1, schedule.monthly_anchor ?? 1));
  let [y, m] = start.split("-").map(Number);
  for (let i = 0; i < 3; i += 1) {
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const key = `${y}-${String(m).padStart(2, "0")}-${String(Math.min(anchor, last)).padStart(2, "0")}`;
    if (key >= start) return key;
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return start;
}

function mergeEvents(into: Map<string, PayoutDayEvent>, list: PayoutDayEvent[]) {
  for (const e of list) {
    const k = e.event_id == null ? "other" : String(e.event_id);
    const cur = into.get(k);
    if (cur) cur.amount_cents += e.amount_cents;
    else into.set(k, { ...e, title: e.event_id == null ? null : e.title });
  }
}

const sortEvents = (m: Map<string, PayoutDayEvent>) =>
  [...m.values()].filter((e) => e.amount_cents !== 0).sort((a, b) => b.amount_cents - a.amount_cents);

export function buildPayoutCalendar(input: {
  schedule: PayoutScheduleInfo | null;
  pending: PendingFunds[];
  payouts: PayoutRow[];
  currency: string;
  now?: Date;
  timeZone?: string;
}): PayoutCalendarResponse {
  const tz = input.timeZone ?? PAYOUT_CALENDAR_TIMEZONE;
  const now = input.now ?? new Date();
  const today = dayKeyInZone(now, tz);
  const days = new Map<string, { status: PayoutDayStatus; amount: number; events: Map<string, PayoutDayEvent> }>();
  let upcoming = 0;
  let inTransit = 0;
  let paid = 0;

  for (const p of input.payouts) {
    const date = dayKeyInZone(new Date(p.arrival_date * 1000), tz);
    const status: PayoutDayStatus =
      p.status === "paid" ? "paid" : p.status === "failed" || p.status === "canceled" ? "failed" : "in_transit";
    if (status === "paid") paid += p.amount_cents;
    if (status === "in_transit") inTransit += p.amount_cents;
    const key = `${date}|${status}`;
    const cur = days.get(key) ?? { status, amount: 0, events: new Map() };
    cur.amount += p.amount_cents;
    mergeEvents(cur.events, p.events);
    days.set(key, cur);
  }

  for (const f of input.pending) {
    const availableKey = dayKeyInZone(new Date(f.available_on * 1000), tz);
    const date = projectPayoutDate(availableKey, input.schedule, today);
    const status: PayoutDayStatus = date ? "estimated" : "unscheduled";
    upcoming += f.net_cents;
    const key = `${date ?? ""}|${status}`;
    const cur = days.get(key) ?? { status, amount: 0, events: new Map() };
    cur.amount += f.net_cents;
    mergeEvents(cur.events, [{ event_id: f.event_id, title: f.title, amount_cents: f.net_cents }]);
    days.set(key, cur);
  }

  const out: PayoutCalendarDay[] = [...days.entries()]
    .map(([key, v]) => ({
      date: key.split("|")[0],
      status: v.status,
      amount_cents: v.amount,
      events: sortEvents(v.events),
    }))
    // Net-zero or negative upcoming days (a refund bigger than that day's sales) stay visible
    // only when they move money; empty days are dropped.
    .filter((d) => d.amount_cents !== 0)
    .sort((a, b) => (a.date || "9999").localeCompare(b.date || "9999"));

  return {
    available: true,
    currency: input.currency,
    timezone: tz,
    schedule: input.schedule,
    days: out,
    totals: { upcoming_cents: upcoming, in_transit_cents: inTransit, paid_cents: paid },
    generated_at: now.toISOString(),
  };
}
