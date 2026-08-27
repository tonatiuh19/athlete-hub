import type { LucideIcon } from "lucide-react";
import {
  Banknote,
  ClipboardList,
  FileText,
  Flag,
  ImageIcon,
  LayoutDashboard,
  ListOrdered,
  Map,
  Percent,
  Settings2,
  Sparkles,
  Ticket,
  TrendingUp,
  Trophy,
  UserCheck,
  Users,
  Waves,
} from "lucide-react";
import {
  canOrganizerEditEvents,
  canOrganizerManageRegistrations,
  canOrganizerViewPayments,
} from "@shared/staffRoles";

/** Top-level console route segments (not edit sub-tabs). */
export type EventConsoleRouteSection =
  | "overview"
  | "edit"
  | "ops"
  | "results"
  | "cobros"
  | "insights"
  | "advanced";

export type EventConsoleNavGroupId =
  | "main"
  | "setup"
  | "operate"
  | "money"
  | "more";

export type EventConsoleNavItem = {
  id: string;
  /** Relative path under `/staff/events/:eventId` (no leading slash). */
  path: string;
  labelKey: string;
  icon: LucideIcon;
  group: EventConsoleNavGroupId;
  /** When set, highlight while on edit with this tab. */
  editTab?: string;
  /** When set, highlight while on ops with this tab. */
  opsTab?: string;
  /** Admin always; organizers via this check. */
  visible: (ctx: EventConsoleAccessCtx) => boolean;
};

export type EventConsoleAccessCtx = {
  isAdmin: boolean;
  organizerRole?: string;
};

const always = () => true;

export const editorsOnly = ({
  isAdmin,
  organizerRole,
}: EventConsoleAccessCtx) =>
  isAdmin || canOrganizerEditEvents(organizerRole ?? "");

export const regsOnly = ({
  isAdmin,
  organizerRole,
}: EventConsoleAccessCtx) =>
  isAdmin || canOrganizerManageRegistrations(organizerRole ?? "");

export const paymentsOnly = ({
  isAdmin,
  organizerRole,
}: EventConsoleAccessCtx) =>
  isAdmin || canOrganizerViewPayments(organizerRole ?? "");

export const resultsOnly = ({
  isAdmin,
  organizerRole,
}: EventConsoleAccessCtx) => {
  if (isAdmin) return true;
  const r = organizerRole ?? "";
  return canOrganizerEditEvents(r) || r === "timing" || r === "operations";
};

export const insightsOnly = ({
  isAdmin,
  organizerRole,
}: EventConsoleAccessCtx) =>
  isAdmin ||
  ["owner", "organizer", "marketing", "finance"].includes(organizerRole ?? "");

const OPS_TABS = new Set(["registrations", "waitlist", "checkin"]);

export function isEventConsoleOpsTab(tab: string | null | undefined): boolean {
  return Boolean(tab && OPS_TABS.has(tab));
}

export const EVENT_CONSOLE_NAV: EventConsoleNavItem[] = [
  {
    id: "overview",
    path: "overview",
    labelKey: "staffPortal.eventConsole.nav.overview",
    icon: LayoutDashboard,
    group: "main",
    visible: always,
  },
  {
    id: "edit",
    path: "edit",
    labelKey: "staffPortal.eventConsole.nav.edit",
    icon: ClipboardList,
    group: "setup",
    visible: editorsOnly,
  },
  {
    id: "details",
    path: "edit?tab=details",
    labelKey: "staffPortal.eventConsole.nav.details",
    icon: ClipboardList,
    group: "setup",
    editTab: "details",
    visible: editorsOnly,
  },
  {
    id: "categories",
    path: "edit?tab=categories",
    labelKey: "staffPortal.eventConsole.nav.categories",
    icon: Ticket,
    group: "setup",
    editTab: "categories",
    visible: editorsOnly,
  },
  {
    id: "discounts",
    path: "edit?tab=discounts",
    labelKey: "staffPortal.eventConsole.nav.discounts",
    icon: Percent,
    group: "setup",
    editTab: "discounts",
    visible: editorsOnly,
  },
  {
    id: "folios",
    path: "edit?tab=folios",
    labelKey: "staffPortal.eventConsole.nav.folios",
    icon: Flag,
    group: "setup",
    editTab: "folios",
    visible: editorsOnly,
  },
  {
    id: "fields",
    path: "edit?tab=fields",
    labelKey: "staffPortal.eventConsole.nav.fields",
    icon: ListOrdered,
    group: "setup",
    editTab: "fields",
    visible: editorsOnly,
  },
  {
    id: "waves",
    path: "edit?tab=waves",
    labelKey: "staffPortal.eventConsole.nav.waves",
    icon: Waves,
    group: "setup",
    editTab: "waves",
    visible: editorsOnly,
  },
  {
    id: "extras",
    path: "edit?tab=extras",
    labelKey: "staffPortal.eventConsole.nav.extras",
    icon: Sparkles,
    group: "setup",
    editTab: "extras",
    visible: editorsOnly,
  },
  {
    id: "course",
    path: "edit?tab=course",
    labelKey: "staffPortal.eventConsole.nav.course",
    icon: Map,
    group: "setup",
    editTab: "course",
    visible: editorsOnly,
  },
  {
    id: "media",
    path: "edit?tab=media",
    labelKey: "staffPortal.eventConsole.nav.media",
    icon: ImageIcon,
    group: "setup",
    editTab: "media",
    visible: editorsOnly,
  },
  {
    id: "waiver",
    path: "edit?tab=waiver",
    labelKey: "staffPortal.eventConsole.nav.waiver",
    icon: FileText,
    group: "setup",
    editTab: "waiver",
    visible: editorsOnly,
  },
  {
    id: "waitlist-setup",
    path: "edit?tab=waitlist",
    labelKey: "staffPortal.eventConsole.nav.waitlistSetup",
    icon: Users,
    group: "setup",
    editTab: "waitlist",
    visible: editorsOnly,
  },
  {
    id: "ops",
    path: "ops",
    labelKey: "staffPortal.eventConsole.nav.ops",
    icon: Users,
    group: "operate",
    visible: regsOnly,
  },
  {
    id: "ops-waitlist",
    path: "ops?tab=waitlist",
    labelKey: "staffPortal.eventConsole.nav.waitlistOps",
    icon: ListOrdered,
    group: "operate",
    opsTab: "waitlist",
    visible: regsOnly,
  },
  {
    id: "ops-checkin",
    path: "ops?tab=checkin",
    labelKey: "staffPortal.eventConsole.nav.checkin",
    icon: UserCheck,
    group: "operate",
    opsTab: "checkin",
    visible: regsOnly,
  },
  {
    id: "results",
    path: "results",
    labelKey: "staffPortal.eventConsole.nav.results",
    icon: Trophy,
    group: "operate",
    visible: resultsOnly,
  },
  {
    id: "cobros",
    path: "cobros",
    labelKey: "staffPortal.eventConsole.nav.cobros",
    icon: Banknote,
    group: "money",
    visible: paymentsOnly,
  },
  {
    id: "insights",
    path: "insights",
    labelKey: "staffPortal.eventConsole.nav.insights",
    icon: TrendingUp,
    group: "money",
    visible: insightsOnly,
  },
  {
    id: "advanced",
    path: "advanced",
    labelKey: "staffPortal.eventConsole.nav.advanced",
    icon: Settings2,
    group: "more",
    visible: editorsOnly,
  },
];

export const EVENT_CONSOLE_GROUP_LABEL_KEYS: Record<
  EventConsoleNavGroupId,
  string
> = {
  main: "staffPortal.eventConsole.groups.main",
  setup: "staffPortal.eventConsole.groups.setup",
  operate: "staffPortal.eventConsole.groups.operate",
  money: "staffPortal.eventConsole.groups.money",
  more: "staffPortal.eventConsole.groups.more",
};

export const EVENT_CONSOLE_GROUP_ORDER: EventConsoleNavGroupId[] = [
  "main",
  "setup",
  "operate",
  "money",
  "more",
];

export function getVisibleEventConsoleNav(
  ctx: EventConsoleAccessCtx,
): EventConsoleNavItem[] {
  return EVENT_CONSOLE_NAV.filter((item) => item.visible(ctx));
}

export function canAccessEventConsoleSection(
  section: EventConsoleRouteSection,
  ctx: EventConsoleAccessCtx,
): boolean {
  switch (section) {
    case "overview":
      return true;
    case "edit":
      return editorsOnly(ctx);
    case "ops":
      return regsOnly(ctx);
    case "results":
      return resultsOnly(ctx);
    case "cobros":
      return paymentsOnly(ctx);
    case "insights":
      return insightsOnly(ctx);
    case "advanced":
      return editorsOnly(ctx);
    default:
      return false;
  }
}

/** Draft / pending → edit; published & others with ops access → ops; else overview. */
export function defaultEventConsolePath(input: {
  status?: string | null;
  isAdmin: boolean;
  organizerRole?: string;
  /** Legacy hub `?tab=` on index — prefer ops when relevant. */
  legacyTab?: string | null;
}): string {
  const ctx = {
    isAdmin: input.isAdmin,
    organizerRole: input.organizerRole,
  };
  const status = input.status ?? "draft";
  const canEdit = editorsOnly(ctx);
  const canOps = regsOnly(ctx);

  if (input.legacyTab === "sponsor-analytics" && insightsOnly(ctx)) {
    return "insights";
  }
  if (isEventConsoleOpsTab(input.legacyTab) && canOps) {
    const tab = input.legacyTab!;
    return tab === "registrations" ? "ops" : `ops?tab=${tab}`;
  }

  if ((status === "draft" || status === "pending_approval") && canEdit) {
    return "edit";
  }
  if (canOps) return "ops";
  if (canEdit) return "edit";
  return "overview";
}

export function eventConsoleBasePath(eventId: number): string {
  return `/staff/events/${eventId}`;
}

export function eventConsoleHref(eventId: number, path: string): string {
  const base = eventConsoleBasePath(eventId);
  if (path.includes("?")) {
    const [p, q] = path.split("?");
    return `${base}/${p}?${q}`;
  }
  return `${base}/${path}`;
}

/** Operations deep link (registrations / waitlist / check-in). */
export function eventConsoleOpsPath(
  eventId: number,
  tab?: string | null,
): string {
  const base = `${eventConsoleBasePath(eventId)}/ops`;
  if (!tab || tab === "registrations") return base;
  return `${base}?tab=${encodeURIComponent(tab)}`;
}

export function eventConsolePaymentsPath(eventId: number): string {
  return `/staff/payments?eventId=${eventId}`;
}

/** Match active nav item from location. */
export function isEventConsoleNavActive(
  item: EventConsoleNavItem,
  pathname: string,
  search: string,
): boolean {
  const baseMatch = pathname.match(/\/staff\/events\/\d+(?:\/(.*))?$/);
  const rest = baseMatch?.[1] ?? "";
  const [restPath] = rest.split("?");
  const tab = new URLSearchParams(search).get("tab");

  if (item.opsTab) {
    return restPath === "ops" && (tab ?? "registrations") === item.opsTab;
  }
  if (item.path === "ops" || item.path.startsWith("ops?")) {
    if (restPath !== "ops") return false;
    const dedicated = EVENT_CONSOLE_NAV.some(
      (n) => n.opsTab && n.opsTab === (tab ?? "registrations"),
    );
    // Parent Operación active for registrations (default) only
    return !dedicated && (!tab || tab === "registrations");
  }

  if (item.editTab) {
    return restPath === "edit" && tab === item.editTab;
  }
  if (item.path.startsWith("edit")) {
    if (restPath !== "edit") return false;
    if (!tab || tab === "overview") return true;
    const dedicated = EVENT_CONSOLE_NAV.some(
      (n) => n.editTab && n.editTab === tab,
    );
    return !dedicated;
  }
  return restPath === item.path || (item.path === "overview" && restPath === "");
}

export function isStaffEventConsolePath(pathname: string): boolean {
  const m = pathname.match(/^\/staff\/events\/(\d+)(?:\/|$)/);
  if (!m) return false;
  if (pathname.includes("/onboarding")) return false;
  return true;
}
