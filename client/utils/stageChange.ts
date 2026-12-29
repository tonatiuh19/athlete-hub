import type { EventCategory, EventDetailResponse } from "@shared/api";
import { categoryDistanceLabel, categoryStageLabel } from "@shared/priceTiers";
import type { StageChangeRow } from "@/store/stageClosed";

export function stageChangeRow(
  key: string,
  from: EventCategory,
  to: EventCategory,
): StageChangeRow {
  return {
    key,
    distance: categoryDistanceLabel(to),
    fromStage: categoryStageLabel(from) ?? from.name,
    toStage: categoryStageLabel(to) ?? to.name,
    fromCents: from.price_cents,
    toCents: to.price_cents,
  };
}

/** Extras the runner picked that are also sold with `categoryId`. */
export function extrasForCategory<T extends { extraId: number }>(
  rows: T[] | undefined,
  detail: EventDetailResponse | null,
  categoryId: number,
): T[] {
  return (rows ?? []).filter((row) => {
    const extra = detail?.extras?.find((e) => e.id === row.extraId);
    if (!extra) return false;
    return (
      (extra.scope_type ?? "all_categories") === "all_categories" ||
      (extra.category_ids ?? []).includes(categoryId)
    );
  });
}
