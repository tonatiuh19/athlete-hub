import { useEffect, useMemo } from "react";
import { format } from "date-fns";
import {
  Navigate,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import {
  Calendar,
  MapPin,
  Users,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import MetaHelmet from "@/components/MetaHelmet";
import PortalErrorAlert from "@/components/athlete/PortalErrorAlert";
import EventConsoleSectionHeader from "@/components/staff/event-console/EventConsoleSectionHeader";
import { SectionShell } from "@/components/staff/event-edit/primitives";
import StaffCheckInPanel from "@/components/staff/StaffCheckInPanel";
import StaffEventRegistrationsPanel from "@/components/staff/StaffEventRegistrationsPanel";
import StaffPaidEventPayoutAlert, {
  eventNeedsPayoutAlert,
} from "@/components/staff/StaffPaidEventPayoutAlert";
import StaffStatusBadge from "@/components/staff/StaffStatusBadge";
import EventCreateStepPublish from "@/components/staff/event-create/EventCreateStepPublish";
import { StaffTableSkeleton } from "@/components/staff/skeletons/StaffSkeletons";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import {
  ScrollableTabsList,
  ScrollableTabsTrigger,
} from "@/components/ui/scrollable-tabs";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  fetchEventHubSummary,
  fetchEventWaitlist,
  offerWaitlistSpot,
  publishStaffEvent,
  revokeWaitlistEntry,
} from "@/store/slices/staffPortalSlice";
import { useEnsureStaffEventDetail } from "@/hooks/useEnsureStaffEventDetail";
import { getDateFnsLocale } from "@/utils/dateLocale";
import {
  canAccessEventConsoleSection,
  eventConsoleHref,
} from "@/utils/eventConsoleNav";
import { staffPayoutSetupPath } from "@/utils/staffNav";
import { isStaffSimulationsEnabled } from "@/utils/staffFeatureFlags";
import type { StaffRole } from "@shared/api";
import { cn } from "@/lib/utils";
import EventOverviewDashboard from "@/components/staff/event-console/EventOverviewDashboard";
import EventOverviewSkeleton from "@/components/staff/event-console/EventOverviewSkeleton";
import { displayAthleteEmail } from "@/utils/athleteEmailDisplay";

const simulationsEnabled = isStaffSimulationsEnabled();
const OPS_TABS = new Set(["registrations", "waitlist", "checkin"]);

export default function StaffEventHub() {
  const { eventId: eventIdParam } = useParams<{ eventId: string }>();
  const eventId = Number(eventIdParam);
  const { t, i18n } = useTranslation();
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();

  const isOverviewRoute = /\/overview\/?$/.test(location.pathname);
  const isOpsRoute = /\/ops\/?$/.test(location.pathname);
  const mode: "overview" | "ops" = isOpsRoute ? "ops" : "overview";

  const { role, user } = useAppSelector((s) => s.staffAuth);
  const staffRole: StaffRole = role === "admin" ? "admin" : "organizer";
  const isAdmin = role === "admin";
  const organizerRole =
    user?.type === "organizer" ? user.role : undefined;
  const accessCtx = { isAdmin, organizerRole };

  const { event, eventDetail, loading: loadingDetail } =
    useEnsureStaffEventDetail(eventId);
  const {
    eventHubSummary,
    waitlistEntries,
    loadingWaitlist,
    eventHubSummaryError,
    waitlistError,
    offeringWaitlist,
    eventDetailError,
    publishingEvent,
    publishError,
  } = useAppSelector((s) => s.staffPortal);

  const tabFromUrl = searchParams.get("tab");
  const tab = useMemo(() => {
    if (mode === "overview") return "overview";
    if (tabFromUrl && OPS_TABS.has(tabFromUrl)) return tabFromUrl;
    return "registrations";
  }, [mode, tabFromUrl]);

  const setTab = (next: string) => {
    if (mode !== "ops") return;
    const nextParams = new URLSearchParams(searchParams);
    if (next === "registrations") nextParams.delete("tab");
    else nextParams.set("tab", next);
    setSearchParams(nextParams, { replace: true });
  };

  const dateLocale = getDateFnsLocale(i18n.language);

  useEffect(() => {
    if (!Number.isFinite(eventId) || !role) return;
    void dispatch(fetchEventHubSummary({ eventId, role: staffRole }));
  }, [dispatch, eventId, staffRole, role]);

  useEffect(() => {
    if (tab === "waitlist" && Number.isFinite(eventId)) {
      void dispatch(fetchEventWaitlist({ eventId, role: staffRole }));
    }
  }, [dispatch, tab, eventId, staffRole]);

  if (!role || (role !== "admin" && role !== "organizer")) {
    return <Navigate to="/staff" replace />;
  }

  if (!Number.isFinite(eventId)) {
    return <Navigate to="/staff/events" replace />;
  }

  if (!isOverviewRoute && !isOpsRoute) {
    return <Navigate to={`/staff/events/${eventId}/overview`} replace />;
  }

  const summary = eventHubSummary;
  const isLoading = loadingDetail && !event;
  const showPaymentsUnavailableAlert = eventNeedsPayoutAlert({
    status: event?.status,
    has_paid_categories:
      event?.has_paid_categories ?? eventHubSummary?.has_paid_categories,
    payments_available:
      event?.payments_available ?? eventHubSummary?.payments_available,
  });
  const loadError = eventDetailError || eventHubSummaryError;

  const reload = () => {
    void dispatch(fetchEventHubSummary({ eventId, role: staffRole }));
  };


  // Payment breakdown (net income) only for roles that can open the payments section.
  const showFinance = Boolean(
    summary?.finance && canAccessEventConsoleSection("cobros", accessCtx),
  );

  const overviewBody =
    (!summary || !event) && !loadError ? (
      <EventOverviewSkeleton withFinance={canAccessEventConsoleSection("cobros", accessCtx)} />
    ) : summary && event ? (
      <EventOverviewDashboard
        eventId={eventId}
        event={event}
        // Money stays hidden for roles without access to the payments section.
        summary={showFinance ? summary : { ...summary, finance: undefined }}
        priceGroups={Object.fromEntries(
          (eventDetail?.categories ?? []).map((c) => [c.id, c.price_group]),
        )}
        accessCtx={accessCtx}
      />
    ) : null;

  const waitlistBody = (
    <SectionShell
      title={t("staffPortal.eventEdit.waitlistTitle")}
      hint={t("staffPortal.eventEdit.waitlistSubtitle")}
    >
      {waitlistError ? (
        <p className="text-xs text-destructive">{waitlistError}</p>
      ) : null}
      {loadingWaitlist ? (
        <StaffTableSkeleton rows={4} columns={3} />
      ) : waitlistEntries.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          {t("staffPortal.eventEdit.waitlistEmpty")}
        </p>
      ) : (
        <div className="space-y-1.5">
          {waitlistEntries.map((entry) => (
            <div
              key={entry.id}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-md border border-border/70 px-2.5 py-2"
            >
              <div>
                <p className="font-medium">
                  {entry.athlete_first_name} {entry.athlete_last_name}
                </p>
                <p className="text-xs text-muted-foreground">
                  {displayAthleteEmail(entry.athlete_email, t, "")}
                </p>
                <p className="text-xs text-muted-foreground mt-1">
                  {entry.category_name} · #{entry.position} ·{" "}
                  {t(`staffPortal.eventEdit.waitlistStatus.${entry.status}`, {
                    defaultValue: entry.status,
                  })}
                </p>
              </div>
              <div className="flex flex-wrap gap-2 shrink-0">
                {entry.status === "waiting" ? (
                  <Button
                    type="button"
                    size="sm"
                    disabled={offeringWaitlist}
                    onClick={() =>
                      dispatch(
                        offerWaitlistSpot({
                          eventId,
                          role: staffRole,
                          waitlistEntryId: entry.id,
                        }),
                      )
                    }
                  >
                    {t("staffPortal.eventEdit.waitlistOffer")}
                  </Button>
                ) : null}
                {entry.status === "waiting" || entry.status === "offered" ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={offeringWaitlist}
                    className="text-destructive border-destructive/40"
                    onClick={() =>
                      dispatch(
                        revokeWaitlistEntry({
                          eventId,
                          role: staffRole,
                          waitlistEntryId: entry.id,
                        }),
                      )
                    }
                  >
                    {t("staffPortal.eventEdit.waitlistRevoke")}
                  </Button>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      )}
    </SectionShell>
  );

  return (
    <div className={cn("w-full min-w-0 overflow-x-clip space-y-6 animate-slide-up")}>
      <MetaHelmet
        title={
          mode === "ops"
            ? t("staffPortal.eventConsole.nav.ops")
            : event?.title ?? t("staffPortal.eventHub.title")
        }
        description={t("staffPortal.eventHub.subtitle")}
      />

      <EventConsoleSectionHeader
        // Resumen's hero already names the event.
        showEventBreadcrumb={mode !== "overview"}
        title={
          mode === "ops"
            ? t("staffPortal.eventConsole.nav.ops")
            : t("staffPortal.eventConsole.nav.overview")
        }
        badge={
          <>
            {event ? <StaffStatusBadge status={event.status} /> : null}
            {simulationsEnabled &&
            event &&
            Number(event.is_simulation) === 1 ? (
              <span className="inline-flex items-center gap-1 rounded-md bg-secondary px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-secondary-foreground">
                {t("simulation.badge")}
              </span>
            ) : null}
          </>
        }
        subdomain={event?.subdomain}
        subdomainLive={
          event?.status === "published" || event?.status === "completed"
        }
      />
      {/* Resumen's hero already shows sport / date / city. */}
      {event && !(mode === "overview" && summary) ? (
        <p className="text-sm text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1 -mt-2">
          {event.sport_name ? <span>{event.sport_name}</span> : null}
          <span className="inline-flex items-center gap-1">
            <Calendar className="w-3.5 h-3.5" />
            {format(new Date(event.start_date), "d MMM yyyy", {
              locale: dateLocale,
            })}
          </span>
          {event.location_city ? (
            <span className="inline-flex items-center gap-1">
              <MapPin className="w-3.5 h-3.5" />
              {event.location_city}
            </span>
          ) : null}
        </p>
      ) : isLoading ? (
        <div className="h-4 w-48 animate-pulse rounded bg-muted" />
      ) : null}

      <PortalErrorAlert error={loadError} onRetry={reload} />

      {showPaymentsUnavailableAlert ? (
        <StaffPaidEventPayoutAlert
          isAdmin={isAdmin}
          organizerId={event?.organizer_id}
          eventEditPath={`/staff/events/${eventId}/edit`}
        />
      ) : null}

      {/* Drafts: the same launch checklist as the creation wizard, so leaving the wizard never loses it. */}
      {!loadError &&
      event &&
      mode === "overview" &&
      event.status === "draft" &&
      canAccessEventConsoleSection("edit", accessCtx) ? (
        <SectionShell>
          <EventCreateStepPublish
            event={event}
            categories={eventDetail?.categories ?? []}
            payoutReady={
              event.has_paid_categories ? Boolean(event.payments_available) : undefined
            }
            waiverCount={0}
            hasCourse={false}
            publishing={publishingEvent}
            publishError={publishError}
            onPublish={() =>
              void dispatch(publishStaffEvent({ eventId, role: staffRole }))
            }
            onFix={(item) => {
              if (item === "payouts") {
                navigate(staffPayoutSetupPath(isAdmin, event.organizer_id));
                return;
              }
              const editTab =
                item === "categories" ? "categories" : item === "location" ? "location" : "details";
              navigate(eventConsoleHref(eventId, `edit?tab=${editTab}`));
            }}
          />
        </SectionShell>
      ) : null}

      {!loadError && event && mode === "overview" ? (
        <div className="space-y-4">{overviewBody}</div>
      ) : null}

      {!loadError && event && mode === "ops" ? (
        <Tabs value={tab} onValueChange={setTab}>
          <ScrollableTabsList>
            <ScrollableTabsTrigger value="registrations">
              <Users className="w-4 h-4 mr-1.5 hidden sm:inline" />
              {t("staffPortal.people.titleRegistrations")}
            </ScrollableTabsTrigger>
            <ScrollableTabsTrigger value="waitlist">
              {t("staffPortal.eventHub.tabWaitlist")}
            </ScrollableTabsTrigger>
            <ScrollableTabsTrigger value="checkin">
              {t("staffPortal.eventHub.tabCheckIn")}
            </ScrollableTabsTrigger>
          </ScrollableTabsList>

          <TabsContent value="registrations" className="mt-4">
            <StaffEventRegistrationsPanel
              eventId={eventId}
              role={staffRole}
              categories={eventDetail?.categories ?? []}
            />
          </TabsContent>
          <TabsContent value="waitlist" className="mt-4">
            {waitlistBody}
          </TabsContent>
          <TabsContent value="checkin" className="mt-4">
            <StaffCheckInPanel eventId={eventId} role={staffRole} />
          </TabsContent>
        </Tabs>
      ) : null}
    </div>
  );
}
