import { useEffect, useState } from "react";
import { Navigate, Outlet, useParams } from "react-router-dom";
import { Menu, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { EventConsoleProvider } from "@/components/staff/event-console/EventConsoleContext";
import EventConsoleSidebar from "@/components/staff/event-console/EventConsoleSidebar";
import EventConsoleVistaPreviaButton from "@/components/staff/event-console/EventConsoleVistaPreviaButton";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import ThemeToggle from "@/components/ThemeToggle";
import { useStaffPortalOptional } from "@/components/staff/StaffPortalContext";
import { Button } from "@/components/ui/button";
import { useEnsureStaffEventDetail } from "@/hooks/useEnsureStaffEventDetail";
import { useAppSelector } from "@/store/hooks";

export default function EventConsoleLayout() {
  const { eventId: eventIdParam } = useParams<{ eventId: string }>();
  const eventId = Number(eventIdParam);
  const { t } = useTranslation();
  const { role, user } = useAppSelector((s) => s.staffAuth);
  const { event } = useEnsureStaffEventDetail(eventId);
  const [mobileOpen, setMobileOpen] = useState(false);
  const portal = useStaffPortalOptional();

  const isAdmin = role === "admin";
  const organizerRole =
    user?.type === "organizer" ? user.role : undefined;

  useEffect(() => {
    setMobileOpen(false);
  }, [eventId]);

  if (!Number.isFinite(eventId)) {
    return <Navigate to="/staff/events" replace />;
  }

  if (!role || (role !== "admin" && role !== "organizer")) {
    return <Navigate to="/staff" replace />;
  }

  return (
    <EventConsoleProvider eventId={eventId}>
      <div className="flex min-h-[calc(100vh-0px)] w-full min-w-0 bg-background">
        <aside className="hidden lg:flex w-[15.5rem] shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground fixed inset-y-0 left-0 z-30">
          <EventConsoleSidebar
            eventId={eventId}
            eventTitle={event?.title}
            eventStatus={event?.status}
            isAdmin={isAdmin}
            organizerRole={organizerRole}
          />
        </aside>

        <div className="flex min-w-0 flex-1 flex-col lg:pl-[15.5rem]">
          <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-2 border-b border-border bg-background/95 px-3 backdrop-blur md:px-5 lg:hidden">
            <div className="min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                {t("staffPortal.eventConsole.shellLabel")}
              </p>
              <p className="truncate text-sm font-bold">
                {event?.title ?? t("staffPortal.eventConsole.loadingTitle")}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <EventConsoleVistaPreviaButton
                size="icon"
                className="sm:hidden"
                iconOnly
              />
              <EventConsoleVistaPreviaButton
                size="sm"
                className="hidden sm:inline-flex"
              />
              {portal ? (
                <>
                  <LanguageSwitcher
                    variant="compact"
                    onLanguageChange={portal.persistLanguage}
                  />
                  <ThemeToggle
                    variant="compact"
                    onThemeChange={portal.persistTheme}
                  />
                </>
              ) : null}
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-9 w-9"
                aria-label={mobileOpen ? "Close menu" : "Open menu"}
                onClick={() => setMobileOpen((v) => !v)}
              >
                {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
              </Button>
            </div>
          </header>

          {mobileOpen ? (
            <div className="fixed inset-0 z-40 bg-sidebar text-sidebar-foreground lg:hidden">
              <div className="flex h-14 items-center justify-end px-3">
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="h-9 w-9 border-sidebar-border bg-transparent"
                  aria-label="Close menu"
                  onClick={() => setMobileOpen(false)}
                >
                  <X className="h-5 w-5" />
                </Button>
              </div>
              <EventConsoleSidebar
                eventId={eventId}
                eventTitle={event?.title}
                eventStatus={event?.status}
                isAdmin={isAdmin}
                organizerRole={organizerRole}
                mobile
                onNavigate={() => setMobileOpen(false)}
              />
            </div>
          ) : null}

          <div className="hidden lg:flex sticky top-0 z-20 h-12 items-center justify-end gap-2 border-b border-border bg-background/90 px-5 backdrop-blur">
            <EventConsoleVistaPreviaButton size="sm" />
            {portal ? (
              <>
                <LanguageSwitcher
                  variant="compact"
                  onLanguageChange={portal.persistLanguage}
                />
                <ThemeToggle
                  variant="compact"
                  onThemeChange={portal.persistTheme}
                />
              </>
            ) : null}
          </div>

          <div className="min-w-0 flex-1 px-4 py-4 md:px-6 md:py-5 max-w-[1600px] w-full mx-auto">
            <Outlet />
          </div>
        </div>
      </div>
    </EventConsoleProvider>
  );
}
