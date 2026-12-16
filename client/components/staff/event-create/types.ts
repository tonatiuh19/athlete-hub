import type {
  EventMediaAsset,
  EventSponsor,
  FeePresentation,
  StaffEventCategory,
} from "@shared/api";
import type { EventExtraShowcaseItem } from "@/components/events/EventExtrasShowcase";
import type { EventScheduleWaveItem } from "@/components/events/EventScheduleWavesList";

export type EventCreateWizardStep =
  | "organizer"
  | "info"
  | "tickets"
  | "extras"
  | "customize"
  | "publish";

/** Organizer self-serve wizard (no org picker). */
export const ORGANIZER_CREATE_WIZARD_STEPS: EventCreateWizardStep[] = [
  "info",
  "tickets",
  "extras",
  "customize",
  "publish",
];

/** Admin create: pick organizer first, then same cool wizard. */
export const ADMIN_CREATE_WIZARD_STEPS: EventCreateWizardStep[] = [
  "organizer",
  "info",
  "tickets",
  "extras",
  "customize",
  "publish",
];

/** @deprecated Prefer role-specific lists — kept as organizer default. */
export const EVENT_CREATE_WIZARD_STEPS = ORGANIZER_CREATE_WIZARD_STEPS;

export function eventCreateWizardSteps(isAdmin: boolean): EventCreateWizardStep[] {
  return isAdmin ? ADMIN_CREATE_WIZARD_STEPS : ORGANIZER_CREATE_WIZARD_STEPS;
}

export function parseEventCreateWizardStep(
  raw: string | null,
  steps: EventCreateWizardStep[],
): EventCreateWizardStep {
  if (raw && steps.includes(raw as EventCreateWizardStep)) {
    return raw as EventCreateWizardStep;
  }
  return steps[0] ?? "info";
}

export type EventCreatePreviewDevice = "phone" | "tablet" | "desktop";

export type EventCreatePreviewCategory = Pick<
  StaffEventCategory,
  | "id"
  | "name"
  | "price_cents"
  | "distance_km"
  | "description"
  | "price_group"
  | "registration_opens_at"
  | "registration_closes_at"
  | "sort_order"
> &
  Partial<Pick<StaffEventCategory, "capacity" | "sold_count">>;

export type EventCreatePreviewData = {
  title: string;
  sportName?: string;
  sportSlug?: string;
  startDate?: string;
  endDate?: string;
  locationCity?: string;
  locationState?: string;
  locationName?: string;
  locationCountry?: string;
  locationLat?: number | string | null;
  locationLng?: number | string | null;
  heroUrl?: string | null;
  bannerUrl?: string | null;
  media?: EventMediaAsset[];
  shortDescription?: string;
  description?: string;
  /** "Reglamento y lineamientos" (rich HTML). */
  rulesHtml?: string;
  subdomain?: string;
  organizerName?: string;
  organizerLogo?: string | null;
  categories: EventCreatePreviewCategory[];
  /** Saved sponsors / start waves / add-ons so the preview matches the public page. */
  sponsors?: EventSponsor[];
  waves?: EventScheduleWaveItem[];
  extras?: EventExtraShowcaseItem[];
  serviceFeePercent?: number;
  feePresentation?: FeePresentation;
  /** Event IANA time zone — wave times render in it. */
  timeZone?: string | null;
};

/** Preview dialog's starting layout: a phone can't render the desktop frame legibly. */
export function initialPreviewDevice(): EventCreatePreviewDevice {
  if (typeof window === "undefined") return "desktop";
  return window.innerWidth < 768 ? "phone" : "desktop";
}
