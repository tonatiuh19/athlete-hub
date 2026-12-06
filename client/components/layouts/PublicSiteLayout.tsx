import { Outlet, useLocation } from "react-router-dom";
import HomeNavbar from "@/components/home/HomeNavbar";
import SiteFooter from "@/components/SiteFooter";
import GlobalSearchOverlay from "@/components/search/GlobalSearchOverlay";
import {
  shouldHidePublicSiteNavbar,
  shouldShowPublicMobileTabBar,
} from "@/utils/mobileTabBar";
import { useAppSelector } from "@/store/hooks";
import { cn } from "@/lib/utils";

export default function PublicSiteLayout() {
  const { pathname } = useLocation();
  const staffToken = useAppSelector((s) => s.staffAuth.token);
  const athleteToken = useAppSelector((s) => s.athleteAuth.token);
  const isHome = pathname === "/";
  const hideSiteNavbar = shouldHidePublicSiteNavbar(pathname);
  const hasMobileTabBar = shouldShowPublicMobileTabBar(pathname, {
    staffSessionActive: Boolean(staffToken),
    athleteSessionActive: Boolean(athleteToken),
  });

  return (
    <div className="flex flex-col bg-page-gradient overflow-x-clip w-full max-w-full min-h-screen">
      {hideSiteNavbar ? null : <HomeNavbar />}
      <main
        className={cn(
          "flex-1 w-full min-w-0 overflow-x-clip md:pb-0",
          hasMobileTabBar && "pb-28",
          !isHome && !hideSiteNavbar && "pt-[4.5rem]",
        )}
      >
        <Outlet />
      </main>
      <SiteFooter />
      <GlobalSearchOverlay />
    </div>
  );
}
