/** Shared by the e2e seed / teardown (tsx) and specs (Playwright). No app imports here. */
export const E2E_USER_AGENT = "playwright-e2e";
export const E2E_STATE_FILE = "tests/e2e/.state.json";

/** The real draft event created for México Imparable (read-only checks). */
export const REAL_EVENT = {
  id: 3046267,
  organizerId: 13377965,
  slug: "mexico-imparable-raices-del-sol-2027-origen-tulum",
  categoryCount: 9,
} as const;

export interface E2EState {
  runId: string;
  organizerId: number;
  memberId: number;
  eventId: number;
  eventSlug: string;
  eventTitle: string;
  categoryIds: Record<string, number>;
  athleteId: number;
  athleteEmail: string;
  athleteUiId: number;
  athleteUiMobileId: number;
  tokens: {
    athlete: string;
    athleteUi: string;
    athleteUiMobile: string;
    organizer: string;
    admin: string | null;
    mirna: string | null;
  };
  adminId: number | null;
  mirnaMemberId: number | null;
}
