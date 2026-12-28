import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Download, Mail, Pencil, QrCode, Users, type LucideIcon } from "lucide-react";
import { formatMoneyCents } from "@/utils/eventFormat";
import { getDateFnsLocale, getNumberLocale } from "@/utils/dateLocale";
import {
  buildAttentionItems,
  daysUntilEvent,
  summarizeDistances,
  type AttentionItem,
} from "@/utils/eventOverview";
import { canAccessEventConsoleSection, eventConsoleHref } from "@/utils/eventConsoleNav";
import type { EventOverviewProps } from "./eventOverviewTypes";
import { eventSubdomainUrl } from "@/utils/eventPublicLinks";

export interface OverviewQuickLink {
  key: string;
  to: string;
  icon: LucideIcon;
  label: string;
}

/** Shared data + derived values for every Resumen layout (A/B/C). */
export function useEventOverviewModel({ eventId, event, summary, priceGroups, accessCtx }: EventOverviewProps) {
  const { t, i18n } = useTranslation();
  const numLocale = getNumberLocale(i18n.language);
  const dateLocale = getDateFnsLocale(i18n.language);
  const money = (cents: number) => `$${formatMoneyCents(cents, numLocale)}`;
  const can = (section: Parameters<typeof canAccessEventConsoleSection>[0]) =>
    canAccessEventConsoleSection(section, accessCtx);

  const days = daysUntilEvent(event.start_date);
  const live = event.status === "published" || event.status === "completed";
  // Hidden while vanity subdomains are unreliable (see eventPublicLinks).
  const publicUrl = eventSubdomainUrl(event.subdomain);
  const finance = summary.finance;
  const distances = summarizeDistances(
    summary.categories.map((c) => ({ ...c, price_group: priceGroups?.[c.id] ?? null })),
  );
  const attention = buildAttentionItems({
    unpaidRegistrations: finance?.unpaid_registrations,
    unpaidConfirmed: finance?.unpaid_confirmed_count,
    oxxoPending: finance?.oxxo_pending,
    paidUnregistered: finance?.paid_unregistered,
    pendingCount: summary.pending_count,
    waitlistCount: summary.waitlist_count,
    cancelledCount: summary.cancelled_count,
  });

  const copyLink = async () => {
    if (!publicUrl) return;
    try {
      await navigator.clipboard.writeText(publicUrl);
      toast.success(t("staffPortal.eventOverview.linkCopied"));
    } catch {
      toast.error(t("staffPortal.eventOverview.linkCopyFailed"));
    }
  };

  const quickLinks: Array<{ key: string; to: string; icon: LucideIcon; label: string }> = [
    can("ops") && { key: "regs", to: eventConsoleHref(eventId, "ops"), icon: Users, label: t("staffPortal.eventOverview.links.registrations") },
    can("ops") && { key: "export", to: eventConsoleHref(eventId, "ops"), icon: Download, label: t("staffPortal.eventOverview.links.export") },
    can("ops") && { key: "checkin", to: eventConsoleHref(eventId, "ops?tab=checkin"), icon: QrCode, label: t("staffPortal.eventOverview.links.checkin") },
    can("comunicacion") && { key: "notify", to: eventConsoleHref(eventId, "comunicacion"), icon: Mail, label: t("staffPortal.eventOverview.links.notify") },
    can("edit") && { key: "edit", to: eventConsoleHref(eventId, "edit"), icon: Pencil, label: t("staffPortal.eventOverview.links.edit") },
  ].filter(Boolean) as Array<{ key: string; to: string; icon: LucideIcon; label: string }>;

  const attentionLink = (item: AttentionItem) =>
    item.kind === "paidUnregistered" || item.kind === "unpaid" || item.kind === "unpaidReused" || item.kind === "oxxoPending"
      ? can("cobros") ? eventConsoleHref(eventId, "cobros") : null
      : item.kind === "waitlist"
        ? can("ops") ? eventConsoleHref(eventId, "ops?tab=waitlist") : null
        : can("ops") ? eventConsoleHref(eventId, "ops") : null;

  const countdown =
    days == null
      ? null
      : days > 1
        ? { big: String(days), small: t("staffPortal.eventOverview.daysLeft") }
        : days === 1
          ? { big: "1", small: t("staffPortal.eventOverview.dayLeft") }
          : days === 0
            ? { big: t("staffPortal.eventOverview.today"), small: t("staffPortal.eventOverview.raceDay") }
            : { big: "✓", small: t("staffPortal.eventOverview.finished") };


  return {
    t,
    numLocale,
    dateLocale,
    money,
    can,
    days,
    live,
    publicUrl,
    finance,
    distances,
    attention,
    attentionLink,
    copyLink,
    quickLinks: quickLinks as OverviewQuickLink[],
    countdown,
  };
}
