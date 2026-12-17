import type { StaffEventHubSummary } from "@shared/api";
import type { EventConsoleAccessCtx } from "@/utils/eventConsoleNav";

export interface OverviewEvent {
  title: string;
  start_date: string;
  location_city?: string | null;
  sport_name?: string | null;
  subdomain?: string | null;
  slug?: string | null;
  status: string;
  registration_opens_at?: string | null;
  registration_closes_at?: string | null;
  timezone?: string | null;
  /** Event-wide cap (all distances); omitted / 0 = no cap. */
  max_registrations?: number | null;
}

export interface EventOverviewProps {
  eventId: number;
  event: OverviewEvent;
  summary: StaffEventHubSummary;
  /** price_group per category id (from the event detail), to group tiers by distance. */
  priceGroups?: Record<number, string | null | undefined>;
  accessCtx: EventConsoleAccessCtx;
}

