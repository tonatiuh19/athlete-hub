import type { EventMediaAsset, StaffEventCategory } from "@shared/api";

export type EventCreateWizardStep = "info" | "tickets" | "customize" | "publish";

export const EVENT_CREATE_WIZARD_STEPS: EventCreateWizardStep[] = [
  "info",
  "tickets",
  "customize",
  "publish",
];

export type EventCreatePreviewDevice = "phone" | "tablet" | "desktop";

export type EventCreatePreviewCategory = Pick<
  StaffEventCategory,
  "id" | "name" | "price_cents" | "distance_km" | "description"
>;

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
  subdomain?: string;
  organizerName?: string;
  organizerLogo?: string | null;
  categories: EventCreatePreviewCategory[];
};
