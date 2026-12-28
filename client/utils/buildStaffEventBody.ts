import { normalizeEnabledPaymentMethods, type PaymentMethodKey } from "@shared/feePlans";
import { eventDescriptionPlainText } from "@/utils/eventDescriptionHtml";
import type { StaffEventDetail, StaffEventUpsertRequest, FeePresentation } from "@shared/api";
import { fromDatetimeLocal, toDatetimeLocal } from "@/utils/datetimeLocal";
import { parseFormCoordinate } from "@/utils/formCoordinates";

export type EventEditFormValues = {
  title: string;
  slug: string;
  sport_type_id: number;
  short_description: string;
  description: string;
  /** "Reglamento y lineamientos" tab (rich HTML). */
  rules_html: string;
  status: string;
  visibility: string;
  featured: boolean;
  requires_waiver: boolean;
  auto_deactivate_after_event: boolean;
  start_date: string;
  end_date: string;
  registration_opens_at: string;
  registration_closes_at: string;
  check_in_opens_at: string;
  check_in_closes_at: string;
  location_city: string;
  location_state: string;
  location_name: string;
  location_lat: string;
  location_lng: string;
  hero_image_url: string;
  banner_image_url: string;
  max_registrations: string;
  max_registrations_per_order: string;
  fee_presentation: "inherit" | FeePresentation;
  msi_enabled: boolean;
  /** v2 fee plan events only. */
  enabled_payment_methods?: PaymentMethodKey[];
  bib_mode: "folio" | "separate";
  /** Runner-facing contact (OXXO voucher); empty = Triboo support. */
  support_email?: string;
};

export function buildEventEditFormValues(
  event: StaffEventDetail | undefined,
  sportTypes: { id: number }[],
): EventEditFormValues {
  return {
    title: event?.title ?? "",
    slug: event?.slug ?? "",
    sport_type_id: event?.sport_type_id ?? sportTypes[0]?.id ?? 0,
    short_description: event?.short_description ?? "",
    description: event?.description ?? "",
    rules_html: event?.rules_html ?? "",
    status: event?.status ?? "draft",
    visibility: event?.visibility ?? "public",
    featured: Boolean(event?.featured),
    requires_waiver: Boolean(event?.requires_waiver),
    auto_deactivate_after_event:
      event?.auto_deactivate_after_event === undefined
        ? true
        : Boolean(event.auto_deactivate_after_event),
    start_date: toDatetimeLocal(event?.start_date),
    end_date: toDatetimeLocal(event?.end_date),
    registration_opens_at: toDatetimeLocal(event?.registration_opens_at),
    registration_closes_at: toDatetimeLocal(event?.registration_closes_at),
    check_in_opens_at: toDatetimeLocal(event?.check_in_opens_at),
    check_in_closes_at: toDatetimeLocal(event?.check_in_closes_at),
    location_city: event?.location_city ?? "",
    location_state: event?.location_state ?? "",
    location_name: event?.location_name ?? "",
    location_lat:
      event?.location_lat != null && event.location_lat !== ""
        ? String(event.location_lat)
        : "",
    location_lng:
      event?.location_lng != null && event.location_lng !== ""
        ? String(event.location_lng)
        : "",
    hero_image_url: event?.hero_image_url ?? "",
    banner_image_url: event?.banner_image_url ?? "",
    max_registrations: event?.max_registrations?.toString() ?? "",
    max_registrations_per_order:
      event?.max_registrations_per_order?.toString() ?? "10",
    fee_presentation: event?.fee_presentation ?? "inherit",
    msi_enabled: Boolean(event?.msi_enabled),
    ...(event?.fee_plan
      ? { enabled_payment_methods: normalizeEnabledPaymentMethods(event.enabled_payment_methods) }
      : {}),
    bib_mode: event?.bib_mode === "separate" ? "separate" : "folio",
    support_email: event?.support_email ?? "",
  };
}

export function buildStaffEventBody(
  values: EventEditFormValues,
  overrides?: Partial<StaffEventUpsertRequest>,
): StaffEventUpsertRequest {
  const location_lat = parseFormCoordinate(values.location_lat);
  const location_lng = parseFormCoordinate(values.location_lng);

  return {
    title: values.title.trim(),
    slug: values.slug.trim() || undefined,
    sport_type_id: Number(values.sport_type_id),
    short_description: values.short_description.trim() || null,
    description: values.description.trim() || null,
    // An empty editor still emits markup like <p></p>; store null so the tab stays hidden.
    rules_html: eventDescriptionPlainText(values.rules_html) ? values.rules_html.trim() : null,
    status: values.status,
    visibility: values.visibility,
    featured: values.featured,
    requires_waiver: values.requires_waiver,
    auto_deactivate_after_event: values.auto_deactivate_after_event,
    start_date: fromDatetimeLocal(values.start_date) ?? values.start_date,
    end_date: fromDatetimeLocal(values.end_date),
    registration_opens_at: fromDatetimeLocal(values.registration_opens_at),
    registration_closes_at: fromDatetimeLocal(values.registration_closes_at),
    check_in_opens_at: fromDatetimeLocal(values.check_in_opens_at),
    check_in_closes_at: fromDatetimeLocal(values.check_in_closes_at),
    location_city: values.location_city.trim() || null,
    location_state: values.location_state.trim() || null,
    location_name: values.location_name.trim() || null,
    location_lat,
    location_lng,
    hero_image_url: values.hero_image_url.trim() || null,
    banner_image_url: values.banner_image_url.trim() || null,
    max_registrations: values.max_registrations
      ? Number(values.max_registrations)
      : null,
    max_registrations_per_order: values.max_registrations_per_order
      ? Number(values.max_registrations_per_order)
      : 10,
    fee_presentation:
      values.fee_presentation === "inherit" ? null : values.fee_presentation,
    msi_enabled: Boolean(values.msi_enabled),
    ...(values.enabled_payment_methods
      ? { enabled_payment_methods: normalizeEnabledPaymentMethods(values.enabled_payment_methods) }
      : {}),
    bib_mode: values.bib_mode === "separate" ? "separate" : "folio",
    ...(values.support_email !== undefined ? { support_email: values.support_email.trim() || null } : {}),
    ...overrides,
  };
}
