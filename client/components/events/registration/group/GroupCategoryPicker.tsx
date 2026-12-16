import type { FeeContext } from "@shared/feePlans";
import { useTranslation } from "react-i18next";
import type { EventCategory, FeePresentation } from "@shared/api";
import { athleteFacingTotalCents } from "@shared/checkoutBreakdown";
import { getCategoryWindowStatus } from "@shared/eventLifecycle";
import { collapsePriceTiers, isTierPriceHidden, priceTierItemStatus } from "@shared/priceTiers";
import {
  evaluateCategoryEligibility,
  type CategoryEligibilityResult,
} from "@shared/categoryEligibility";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatEventDate, formatPriceMxn } from "@/utils/eventFormat";
import { cn } from "@/lib/utils";

interface GroupCategoryPickerProps {
  id: string;
  categories: EventCategory[];
  value: number;
  onChange: (categoryId: number) => void;
  /** Participant profile for eligibility; null = unknown (account by email). */
  athlete: { date_of_birth?: string | null; gender?: string | null } | null;
  eventStartDate: string;
  /** Event IANA timezone for "opens on" dates of price stages. */
  eventTimeZone?: string | null;
  serviceFeePercent: number;
  /** v2 fee plan context (single participant). */
  feeContext?: FeeContext | null;
  feePresentation: FeePresentation;
  invalid?: boolean;
}

export function categoryEligibilityFor(
  category: EventCategory,
  athlete: GroupCategoryPickerProps["athlete"],
  eventStartDate: string,
): CategoryEligibilityResult {
  if (!athlete) return { eligible: true };
  const result = evaluateCategoryEligibility(category, athlete, eventStartDate);
  // Profile not filled yet (guest DOB/gender pending) — don't block, re-check later.
  if ("reason" in result && result.reason === "missing_profile") return { eligible: true };
  return result;
}

/** Category dropdown with athlete-facing price, age/gender eligibility and price tiers. */
export default function GroupCategoryPicker({
  id,
  categories,
  value,
  onChange,
  athlete,
  eventStartDate,
  eventTimeZone,
  serviceFeePercent,
  feeContext,
  feePresentation,
  invalid = false,
}: GroupCategoryPickerProps) {
  const { t, i18n } = useTranslation();

  const reasonLabel = (r: CategoryEligibilityResult) =>
    !("reason" in r)
      ? null
      : r.reason === "age"
        ? t("groupRegistration.ineligibleAge")
        : t("groupRegistration.ineligibleGender");

  return (
    <Select value={value ? String(value) : undefined} onValueChange={(v) => onChange(Number(v))}>
      <SelectTrigger
        id={id}
        aria-invalid={invalid || undefined}
        className={cn("h-12 rounded-xl bg-card", invalid && "border-destructive")}
      >
        <SelectValue placeholder={t("groupRegistration.selectCategory")} />
      </SelectTrigger>
      <SelectContent>
        {/* Price tiers: only the current tier of each group is offered (ungrouped unchanged). */}
        {collapsePriceTiers(categories).map((tierItem) => {
          const cat = tierItem.category;
          const priceHidden = isTierPriceHidden(tierItem);
          const eligibility = categoryEligibilityFor(cat, athlete, eventStartDate);
          // Price stage outside its own dates (checkout would reject it).
          const stageStatus = priceTierItemStatus(tierItem);
          const stageLabel =
            stageStatus === "open"
              ? null
              : stageStatus === "not_open" && cat.registration_opens_at
                ? t("groupRegistration.categoryOpensOn", {
                    date: formatEventDate(cat.registration_opens_at, i18n.language, eventTimeZone),
                  })
                : t("groupRegistration.categoryStageClosed");
          const priceCents = athleteFacingTotalCents(
            Number(cat.price_cents),
            serviceFeePercent,
            feePresentation,
            feeContext,
          );
          const ageRange =
            cat.min_age != null || cat.max_age != null
              ? t("groupRegistration.ageRange", {
                  min: cat.min_age ?? 0,
                  max: cat.max_age ?? "+",
                })
              : null;
          return (
            <SelectItem
              key={cat.id}
              value={String(cat.id)}
              textValue={cat.name}
              disabled={!eligibility.eligible || stageLabel != null}
              className="py-2.5"
              description={
                stageLabel ? (
                  <span className="text-muted-foreground group-focus:text-current">{stageLabel}</span>
                ) : eligibility.eligible ? (
                  ageRange
                ) : (
                  <span className="text-destructive group-focus:text-current">
                    {reasonLabel(eligibility)}
                  </span>
                )
              }
            >
              <span className="flex w-full items-baseline gap-3">
                <span className="min-w-0 truncate font-medium">{cat.name}</span>
                <span className="ml-auto shrink-0 font-semibold tabular-nums text-primary group-focus:text-current">
                  {priceHidden
                    ? t("eventDetail.tiers.soon")
                    : Number(cat.price_cents) > 0
                      ? formatPriceMxn(priceCents, i18n.language)
                      : t("registrationWizard.extras.free")}
                </span>
              </span>
            </SelectItem>
          );
        })}
      </SelectContent>
    </Select>
  );
}
