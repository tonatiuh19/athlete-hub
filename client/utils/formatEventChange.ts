import { format } from "date-fns";
import type { TFunction } from "i18next";
import { storedUtcToEventWall } from "@shared/checkInWindow";
import type { ChangeBlock, EventChange } from "@shared/eventChangeImpact";
import type { SportType } from "@shared/api";
import { getDateFnsLocale } from "@/utils/dateLocale";
import { formatMoneyCents } from "@/utils/eventFormat";

/** Stored UTC digits → "sáb 14 feb 2026 · 07:00" in the event timezone. */
export function formatChangeDateTime(
  utcDigits: string | null,
  timeZone: string,
  language: string,
): string | null {
  if (!utcDigits) return null;
  const wall = storedUtcToEventWall(utcDigits, timeZone);
  const m = wall.match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})/);
  if (!m) return wall;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
  return format(d, "EEE d MMM yyyy · HH:mm", { locale: getDateFnsLocale(language) });
}

export function formatChangeValue(
  change: EventChange,
  value: string | null,
  opts: { t: TFunction; language: string; timeZone: string; sportTypes: SportType[] },
): string {
  const { t, language, timeZone, sportTypes } = opts;
  if (value == null || value === "") return t("staffPortal.changeImpact.empty");
  switch (change.kind) {
    case "datetime":
      return formatChangeDateTime(value, timeZone, language) ?? value;
    case "money": {
      const cents = Number(value);
      return cents === 0 ? t("staffPortal.changeImpact.free") : `$${formatMoneyCents(cents, language)}`;
    }
    case "sport":
      return sportTypes.find((s) => s.id === Number(value))?.name ?? value;
    case "gender":
      return t(`staffPortal.changeImpact.gender.${value}`, { defaultValue: value });
    case "boolean":
      return value === "1"
        ? t("staffPortal.changeImpact.active")
        : t("staffPortal.changeImpact.inactive");
    default:
      return value;
  }
}

export function changeFieldLabel(change: EventChange, t: TFunction): string {
  const label = t(`staffPortal.changeImpact.fields.${change.field}`);
  return change.category_name && change.field.startsWith("category_")
    ? `${label} · ${change.category_name}`
    : label;
}

export function changeBlockMessage(
  block: ChangeBlock,
  opts: { t: TFunction; language: string; timeZone: string },
): string {
  return opts.t(`staffPortal.changeImpact.blocks.${block.code}`, {
    category: block.category_name ?? "",
    count: block.count ?? 0,
    at: formatChangeDateTime(block.at ?? null, opts.timeZone, opts.language) ?? "",
  });
}
