import { useTranslation } from "react-i18next";
import type { AttentionItem } from "@/utils/eventOverview";

const MAX_NAMES = 4;

/** Second line of a "Requiere tu atención" item: who is affected, or when OXXO vouchers expire. */
export default function AttentionDetail({ item, timeZone }: { item: AttentionItem; timeZone?: string | null }) {
  const { t, i18n } = useTranslation();

  if (item.kind === "oxxoPending") {
    if (!item.expiresAt) return null;
    let when: string;
    try {
      when = new Intl.DateTimeFormat(i18n.language, {
        day: "numeric",
        month: "short",
        hour: "numeric",
        minute: "2-digit",
        ...(timeZone ? { timeZone } : {}),
      }).format(new Date(item.expiresAt));
    } catch {
      when = new Date(item.expiresAt).toLocaleString(i18n.language);
    }
    return (
      <span className="mt-0.5 block text-xs font-normal opacity-80" data-testid="attention-detail">
        {t("staffPortal.eventOverview.attentionDetail.oxxoExpires", { when })}
      </span>
    );
  }

  if (item.kind !== "paidUnregistered" && item.kind !== "unpaid" && item.kind !== "unpaidReused") return null;
  const names = item.names ?? [];
  const shown = names.slice(0, MAX_NAMES).join(", ");
  const more = names.length - MAX_NAMES;
  return (
    <span className="mt-0.5 block text-xs font-normal opacity-80" data-testid="attention-detail">
      {t(`staffPortal.eventOverview.attentionDetail.${item.kind}`)}
      {shown ? (
        <span className="mt-0.5 block font-medium">
          {shown}
          {more > 0 ? ` ${t("staffPortal.eventOverview.attentionDetail.more", { count: more })}` : ""}
        </span>
      ) : null}
    </span>
  );
}
