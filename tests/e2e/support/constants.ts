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
  /** Athlete for registration-answers / profile-eligibility specs (female, 1995-03-15) */
  athleteAnswersId?: number;
  tokens: {
    athlete: string;
    athleteUi: string;
    athleteUiMobile: string;
    athleteAnswers?: string;
    organizer: string;
    admin: string | null;
    /** Plain `admin` role (not super_admin), seeded e2e-admin-<run>@test.local. */
    plainAdmin?: string;
    mirna: string | null;
  };
  adminId: number | null;
  plainAdminId?: number;
  mirnaMemberId: number | null;
  /** Paid-checkout fixture (Stripe TEST mode); null when E2E_SKIP_PAID=1. */
  paid: E2EPaidState | null;
  /** Free multi-/single-distance events for distance-selection specs (absent in older state files). */
  distance?: E2EDistanceState;
  /** Set by global-setup (unix seconds, minus slack): lower bound for Stripe event cleanup. */
  startedAt?: number;
  webhookPingId?: string | null;
}

/** Paid athletes, one per scenario (fresh Stripe customer / no saved cards / no registrations). */
export const PAID_ATHLETE_KEYS = [
  "cardDesktop",
  "cardMobile",
  "decline",
  "threeDS",
  "oxxoPaid",
  "oxxoExpired",
  "oxxoVoucher",
  "oxxoVoucherMobile",
  "oxxoGroup",
  "oxxoLimit",
  "oxxoHold",
  "tier",
  "tierRival",
  "idem",
  "group",
  "apiCard",
  "race",
  "stageCardDesktop",
  "stageCardMobile",
  "stageOxxo",
  "stageLate",
  "stageTimer",
  "stageGroup",
  "stageApi",
  "stageVoucher",
] as const;
export type PaidAthleteKey = (typeof PAID_ATHLETE_KEYS)[number];

export interface E2EPaidState {
  organizerId: number;
  memberId: number;
  eventId: number;
  eventSlug: string;
  eventTitle: string;
  categoryIds: Record<string, number>;
  /**
   * destination: organizer has a ready Stripe Connect account → PIs carry transfer_data +
   * application_fee_amount. platform: Connect account not onboarded yet → the app's manual (SPEI
   * payout) rail charges on the platform account; destination-only assertions are skipped.
   */
  rail: "destination" | "platform";
  stripeAccountId: string | null;
  payoutAccountId: number | null;
  athletes: Record<PaidAthleteKey, { id: number; email: string; token: string }>;
}

export interface E2EDistanceEvent {
  eventId: number;
  eventSlug: string;
  eventTitle: string;
  categoryIds: Record<string, number>;
}

type E2EDistanceAthlete = { id: number; email: string; token: string };

/** Free distance-selection fixture (see seedDistance in seed.ts). */
export interface E2EDistanceState {
  multi: E2EDistanceEvent;
  single: E2EDistanceEvent;
  /** Per Playwright project: single-checkout athlete, group buyer, buyer's friend (account participant). */
  athletes: Record<"desktop" | "mobile", Record<"single" | "buyer" | "friend", E2EDistanceAthlete>>;
  /**
   * Runner identity specs (group-guest-identity.e2e.ts): per project, a group buyer and an existing
   * account of ANOTHER person ("Otra Persona", 1985-07-20) whose email a buyer might type for a runner.
   * Managed runners get internal `runner+…@managed.triboosport.invalid` profiles: their last name
   * carries `E2E<runId>` so teardown can sweep them.
   */
  identity?: Record<"desktop" | "mobile", Record<"buyer" | "other", E2EDistanceAthlete>>;
}
