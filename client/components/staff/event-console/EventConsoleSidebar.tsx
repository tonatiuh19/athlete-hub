import { Link, NavLink, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowLeft } from "lucide-react";
import EventConsoleVistaPreviaButton from "@/components/staff/event-console/EventConsoleVistaPreviaButton";
import StaffStatusBadge from "@/components/staff/StaffStatusBadge";
import { cn } from "@/lib/utils";
import {
  EVENT_CONSOLE_GROUP_LABEL_KEYS,
  EVENT_CONSOLE_GROUP_ORDER,
  eventConsoleHref,
  getVisibleEventConsoleNav,
  isEventConsoleNavActive,
  type EventConsoleNavGroupId,
} from "@/utils/eventConsoleNav";

type Props = {
  eventId: number;
  eventTitle?: string;
  eventStatus?: string;
  isAdmin: boolean;
  organizerRole?: string;
  mobile?: boolean;
  onNavigate?: () => void;
};

export default function EventConsoleSidebar({
  eventId,
  eventTitle,
  eventStatus,
  isAdmin,
  organizerRole,
  mobile = false,
  onNavigate,
}: Props) {
  const { t } = useTranslation();
  const location = useLocation();
  const items = getVisibleEventConsoleNav({ isAdmin, organizerRole });

  const byGroup = EVENT_CONSOLE_GROUP_ORDER.map((group) => ({
    group,
    items: items.filter((i) => i.group === group),
  })).filter((g) => g.items.length > 0);

  const linkClass = (active: boolean) =>
    cn(
      "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
      active
        ? "bg-primary/15 text-primary"
        : "text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
    );

  return (
    <div className="flex h-full flex-col">
      <div className="shrink-0 space-y-3 border-b border-sidebar-border p-4">
        <Link
          to="/staff/events"
          onClick={onNavigate}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-sidebar-foreground/60 hover:text-primary transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          {t("staffPortal.eventConsole.backToEvents")}
        </Link>
        <div className="min-w-0 space-y-1.5">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-sidebar-foreground/50">
            {t("staffPortal.eventConsole.shellLabel")}
          </p>
          <h2 className="text-sm font-bold leading-snug text-sidebar-foreground line-clamp-2">
            {eventTitle ?? t("staffPortal.eventConsole.loadingTitle")}
          </h2>
          {eventStatus ? (
            <StaffStatusBadge status={eventStatus} />
          ) : null}
        </div>
        <EventConsoleVistaPreviaButton
          variant="sidebar"
          size="sm"
          className="w-full justify-center"
        />
      </div>

      <nav className="flex-1 overflow-y-auto p-3 space-y-4">
        {byGroup.map(({ group, items: groupItems }) => (
          <div key={group}>
            <p className="px-3 mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-sidebar-foreground/45">
              {t(EVENT_CONSOLE_GROUP_LABEL_KEYS[group as EventConsoleNavGroupId])}
            </p>
            <ul className="space-y-0.5">
              {groupItems.map((item) => {
                const to = eventConsoleHref(eventId, item.path);
                const active = isEventConsoleNavActive(
                  item,
                  location.pathname,
                  location.search,
                );
                return (
                  <li key={item.id}>
                    <NavLink
                      to={to}
                      end={item.path === "overview"}
                      onClick={onNavigate}
                      className={linkClass(active)}
                    >
                      <item.icon className="w-4 h-4 shrink-0 opacity-90" />
                      <span className="truncate">{t(item.labelKey)}</span>
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
    </div>
  );
}
