import type { EventCreatePreviewData } from "@/components/staff/event-create/types";
import type {
  EventSponsor,
  FeePresentation,
  StaffEventCategory,
  StaffEventDetail,
  StaffEventExtra,
  StaffScheduleWaveRow,
} from "@shared/api";
import { fromDatetimeLocal } from "@/utils/datetimeLocal";
import { normalizeCdnUploadUrl } from "@/lib/cdn-url";

export type BuildEventEditPreviewInput = {
  formValues: {
    title: string;
    sport_type_id: number;
    start_date: string;
    end_date?: string;
    location_city: string;
    location_state?: string;
    location_name?: string;
    location_lat?: string;
    location_lng?: string;
    short_description?: string;
    hero_image_url?: string;
    rules_html?: string;
  };
  event?: StaffEventDetail | null;
  categories: StaffEventCategory[];
  heroPreviewUrl?: string | null;
  bannerPreviewUrl?: string | null;
  media?: EventCreatePreviewData["media"];
  sportName?: string;
  sportSlug?: string;
  organizerName?: string;
  organizerLogo?: string | null;
  sponsors?: EventSponsor[];
  scheduleWaves?: StaffScheduleWaveRow[];
  extras?: StaffEventExtra[];
  feePresentation?: FeePresentation;
};

/** Preview-shaped sponsors / waves / add-ons (saved data, active add-ons only). */
export function previewEventExtrasData(input: {
  sponsors?: EventSponsor[];
  scheduleWaves?: StaffScheduleWaveRow[];
  extras?: StaffEventExtra[];
  event?: StaffEventDetail | null;
  feePresentation?: FeePresentation;
}): Pick<
  EventCreatePreviewData,
  "sponsors" | "waves" | "extras" | "serviceFeePercent" | "feePresentation" | "timeZone"
> {
  const feePercent = Number(
    input.event?.service_fee_percent ?? input.event?.organizer_service_fee_percent ?? 0,
  );
  return {
    sponsors: input.sponsors ?? [],
    waves: (input.scheduleWaves ?? []).map((w) => ({
      key: w.id,
      name: w.name,
      starts_at: w.starts_at,
      capacity: w.capacity ?? null,
    })),
    extras: (input.extras ?? []).filter((x) => x.is_active !== 0 && x.is_active !== false),
    serviceFeePercent: Number.isFinite(feePercent) ? feePercent : 0,
    feePresentation: input.feePresentation,
    timeZone: input.event?.timezone ?? null,
  };
}

export function buildEventEditPreviewData(
  input: BuildEventEditPreviewInput,
): EventCreatePreviewData {
  const { formValues, event, categories } = input;

  const heroUrl =
    input.heroPreviewUrl ??
    (formValues.hero_image_url
      ? normalizeCdnUploadUrl(formValues.hero_image_url)
      : null) ??
    (event?.hero_image_url ? normalizeCdnUploadUrl(event.hero_image_url) : null);

  const bannerUrl =
    input.bannerPreviewUrl ??
    (event?.banner_image_url ? normalizeCdnUploadUrl(event.banner_image_url) : null);

  return {
    title: formValues.title.trim() || event?.title || "",
    sportName: input.sportName,
    sportSlug: input.sportSlug,
    startDate: formValues.start_date
      ? fromDatetimeLocal(formValues.start_date) ?? formValues.start_date
      : event?.start_date,
    endDate: formValues.end_date
      ? fromDatetimeLocal(formValues.end_date) ?? formValues.end_date
      : event?.end_date ?? undefined,
    locationCity: formValues.location_city || event?.location_city || undefined,
    locationState: formValues.location_state || event?.location_state || undefined,
    locationName: formValues.location_name || event?.location_name || undefined,
    locationCountry: event?.location_country ?? "MX",
    locationLat: formValues.location_lat || event?.location_lat || undefined,
    locationLng: formValues.location_lng || event?.location_lng || undefined,
    heroUrl,
    bannerUrl,
    media: input.media,
    shortDescription: formValues.short_description?.trim() || event?.short_description || undefined,
    description: event?.description?.trim() || undefined,
    rulesHtml: formValues.rules_html?.trim() || event?.rules_html?.trim() || undefined,
    subdomain: event?.subdomain || undefined,
    organizerName: input.organizerName ?? event?.organizer_name ?? undefined,
    organizerLogo: input.organizerLogo ?? null,
    categories: categories
      .filter((c) => c.is_active !== 0 && c.is_active !== false)
      .map((c) => ({
        id: c.id,
        name: c.name,
        price_cents: c.price_cents,
        distance_km: c.distance_km ?? undefined,
        description: c.description ?? undefined,
        price_group: c.price_group ?? null,
        registration_opens_at: c.registration_opens_at ?? null,
        registration_closes_at: c.registration_closes_at ?? null,
        sort_order: c.sort_order,
        capacity: c.capacity ?? null,
        sold_count: c.sold_count,
      })),
    ...previewEventExtrasData(input),
  };
}
