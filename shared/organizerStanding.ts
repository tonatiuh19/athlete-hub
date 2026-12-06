/**
 * Organizer standing — one source of truth for what "suspended" and "archived" mean.
 *
 *  active / pending → normal (pending = self-signup still onboarding)
 *  suspended / inactive → team can't sign in or use the console; events hidden + no checkout
 *  archived (organizers.deleted_at set) → same as suspended, plus hidden from admin lists
 *    (restorable from the "Archivados" filter). History (registrations, payments) is kept.
 */

export const ORGANIZER_BLOCKED_STATUSES = ["suspended", "inactive"] as const;

export type OrganizerAccessBlock = "organizer_archived" | "organizer_suspended";

export function organizerAccessBlock(row: {
  status?: string | null;
  deleted_at?: string | Date | null;
} | null | undefined): OrganizerAccessBlock | null {
  if (!row) return "organizer_archived";
  if (row.deleted_at) return "organizer_archived";
  const status = String(row.status ?? "").toLowerCase();
  if ((ORGANIZER_BLOCKED_STATUSES as readonly string[]).includes(status)) return "organizer_suspended";
  return null;
}

/** SQL predicate: organizer (aliased) may be shown publicly / sell registrations. */
export function organizerPublicSql(alias = "o"): string {
  return `${alias}.deleted_at IS NULL AND ${alias}.status NOT IN ('suspended','inactive')`;
}

export interface ArchiveImpactInput {
  /** Upcoming (not yet ended) events that already have confirmed registrations. */
  eventsWithRegistrations: { id: number; title: string; start_date: string; confirmed: number }[];
  upcomingPublishedEvents: number;
  draftEvents: number;
  pastEvents: number;
  activeMembers: number;
  totalConfirmedRegistrations: number;
}

export interface ArchiveImpact extends ArchiveImpactInput {
  /** True when archiving must be refused until the blockers are resolved. */
  blocked: boolean;
  blockers: ("upcoming_registrations")[];
}

/**
 * Archiving is refused while athletes hold confirmed spots in upcoming events — hiding the
 * organizer would strand people who already paid. Everything else is a (shown) consequence.
 */
export function evaluateArchiveImpact(input: ArchiveImpactInput): ArchiveImpact {
  const blockers: ArchiveImpact["blockers"] = [];
  if (input.eventsWithRegistrations.some((e) => Number(e.confirmed) > 0)) blockers.push("upcoming_registrations");
  return { ...input, blocked: blockers.length > 0, blockers };
}

/** Typed-name confirmation: case/space/accent-insensitive so admins aren't tripped by accents. */
export function archiveConfirmationMatches(organizerName: string, typed: unknown): boolean {
  const norm = (s: string) =>
    s
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  if (typeof typed !== "string") return false;
  const a = norm(organizerName);
  return a.length > 0 && a === norm(typed);
}
