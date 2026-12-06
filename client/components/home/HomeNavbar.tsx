import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { Search } from "lucide-react";
import { motion } from "framer-motion";
import { useTranslation } from "react-i18next";
import TribooLogo from "@/components/brand/TribooLogo";
import NavUserAvatar from "@/components/nav/NavUserAvatar";
import { cn } from "@/lib/utils";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { fetchAthleteMe } from "@/store/slices/athleteAuthSlice";
import { useIsDarkTheme } from "@/hooks/use-is-dark-theme";
import SearchPill from "@/components/search/SearchPill";
import { openGlobalSearch } from "@/store/slices/globalSearchSlice";
import { useHomeNavScroll } from "./useHomeNavScroll";
import { HOME_HERO_SEARCH_ID } from "./homeNavConstants";

/**
 * True when the home hero search is scrolled out of view (or absent). The navbar shows its
 * own search only then, so the home page never has two search boxes on screen.
 */
function useHeroSearchHidden(enabled: boolean): boolean {
  const [hidden, setHidden] = useState(!enabled);
  useEffect(() => {
    if (!enabled) {
      setHidden(true);
      return;
    }
    const el = document.getElementById(HOME_HERO_SEARCH_ID);
    if (!el) {
      setHidden(true);
      return;
    }
    const io = new IntersectionObserver(([entry]) => setHidden(!entry.isIntersecting), {
      rootMargin: "-72px 0px 0px 0px",
    });
    io.observe(el);
    return () => io.disconnect();
  }, [enabled]);
  return hidden;
}

const NAV_SECTIONS = [
  { key: "home.navEvents", href: "/events" },
  { key: "home.navLeaderboards", href: "/#leaderboards" },
  { key: "home.navBlog", href: "/blog" },
  { key: "home.navCommunities", href: "/communities" },
] as const;

/** Past this scroll offset the bar compacts (shorter, denser glass). */
const COMPACT_AFTER_PX = 24;

function useScrolledPast(px: number): boolean {
  const [past, setPast] = useState(false);
  useEffect(() => {
    const update = () => setPast(window.scrollY > px);
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, [px]);
  return past;
}

export default function HomeNavbar() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const { pathname } = useLocation();
  const isHome = pathname === "/";
  const isDarkTheme = useIsDarkTheme();
  const { token, user, loading } = useAppSelector((s) => s.athleteAuth);
  const { solid: scrollSolid, scrollProgress } = useHomeNavScroll(undefined, isHome);
  const compact = useScrolledPast(COMPACT_AFTER_PX);
  const eventsQuery = useAppSelector((s) => s.marketplace.filters.q);
  const showNavSearch = useHeroSearchHidden(isHome);

  const navSolid = !isHome || scrollSolid;
  const overDarkHero = isHome && !scrollSolid && isDarkTheme;
  const onLightSurface = !overDarkHero;

  useEffect(() => {
    if (token && !user) dispatch(fetchAthleteMe());
  }, [token, user, dispatch]);

  const isLoggedIn = Boolean(token && user);

  const authButtonClass = cn(
    "text-xs sm:text-sm font-semibold rounded-xl transition-all duration-300 whitespace-nowrap",
    onLightSurface
      ? "btn-primary px-3 py-2 sm:px-5 sm:py-2.5"
      : "px-3 py-2 sm:px-5 sm:py-2.5 text-primary border border-primary/40 bg-white/[0.06] backdrop-blur-md hover:bg-primary/15 hover:border-primary/70 hover:shadow-glow-triboo",
  );

  const portalChipClass = cn(
    "inline-flex items-center gap-2 sm:gap-2.5 rounded-full pl-1 pr-3 sm:pr-4 py-1 text-xs sm:text-sm font-semibold transition-all duration-300 whitespace-nowrap",
    onLightSurface
      ? "border border-border bg-card/90 text-foreground hover:border-primary/45 hover:bg-primary/5 hover:shadow-glow-triboo"
      : "border border-white/15 bg-white/[0.08] text-white backdrop-blur-md hover:border-primary/50 hover:bg-white/[0.12] hover:shadow-glow-triboo",
  );

  const navLinkClass = onLightSurface
    ? "text-muted-foreground hover:text-primary hover:bg-primary/5"
    : "text-white/75 hover:text-white hover:bg-white/5";

  return (
    <header
      className={cn(
        "fixed top-0 left-0 right-0 z-50 transition-[background-color,box-shadow,border-color,backdrop-filter] duration-500 ease-out",
        navSolid
          ? "home-nav-solid"
          : overDarkHero
            ? "home-nav-glass"
            : "home-nav-glass-light",
      )}
    >
      <div
        className="absolute bottom-0 left-0 h-[2px] bg-triboo-gradient origin-left transition-opacity duration-300"
        style={{
          width: `${scrollProgress * 100}%`,
          opacity: navSolid ? 0.95 : 0.5,
        }}
        aria-hidden
      />

      <div
        className={cn(
          "relative max-w-7xl mx-auto px-4 md:px-6 flex items-center justify-between gap-3 min-w-0 transition-[height] duration-300 ease-out",
          compact ? "h-[3.75rem]" : "h-[4.5rem]",
        )}
      >
        <TribooLogo
          surface={overDarkHero ? "dark" : "auto"}
          className={cn(
            "shrink-0 transition-[height] duration-300",
            compact ? "h-8 sm:h-9" : "h-9 sm:h-10",
          )}
        />

        {/* The one site-wide search entry point. */}
        <div
          className={cn(
            "hidden md:block flex-1 min-w-0 max-w-sm lg:max-w-md transition-all duration-300",
            showNavSearch ? "opacity-100 translate-y-0" : "pointer-events-none opacity-0 -translate-y-2",
          )}
          aria-hidden={!showNavSearch}
        >
          <SearchPill
            size="sm"
            label={pathname === "/events" ? eventsQuery : undefined}
            tone={overDarkHero ? "glass" : "solid"}
            showShortcut
          />
        </div>

        <nav className="hidden lg:flex items-center gap-0.5 shrink-0">
          {NAV_SECTIONS.map(({ key, href }) =>
            href.startsWith("/") && !href.includes("#") ? (
              <Link
                key={key}
                to={href}
                className={cn(
                  "home-nav-link relative px-3 py-2 text-sm font-medium rounded-lg transition-colors duration-300",
                  navLinkClass,
                )}
              >
                {t(key)}
              </Link>
            ) : (
              <a
                key={key}
                href={href}
                className={cn(
                  "home-nav-link relative px-3 py-2 text-sm font-medium rounded-lg transition-colors duration-300",
                  navLinkClass,
                )}
              >
                {t(key)}
              </a>
            ),
          )}
        </nav>

        {/* Mobile: search + auth */}
        <div className="flex md:hidden items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => dispatch(openGlobalSearch())}
            className={cn(
              "flex h-10 w-10 items-center justify-center rounded-full border transition-colors active:scale-95",
              onLightSurface
                ? "border-border bg-card/90 text-foreground hover:border-primary/45"
                : "border-white/15 bg-white/[0.08] text-white backdrop-blur-md",
              !showNavSearch && "hidden",
            )}
            aria-label={t("globalSearch.open")}
          >
            <Search className="h-4 w-4" />
          </button>
          {token && !user && loading ? (
            <div
              className={cn(
                "h-9 w-16 rounded-xl animate-pulse",
                onLightSurface ? "bg-muted" : "bg-white/10",
              )}
              aria-hidden
            />
          ) : isLoggedIn && user ? (
            <Link to="/portal" className={cn(portalChipClass, "pl-1 pr-3")}>
              <NavUserAvatar
                firstName={user.firstName}
                lastName={user.lastName}
                avatarUrl={user.avatarUrl}
                onLightSurface={onLightSurface}
              />
              <span className="max-w-[5rem] truncate">{user.firstName}</span>
            </Link>
          ) : (
            <Link to="/login" className={authButtonClass}>
              {t("home.hero.signUp")}
            </Link>
          )}
        </div>

        <div className="hidden md:flex items-center gap-2 sm:gap-3 shrink-0">
          {token && !user && loading ? (
            <div
              className={cn(
                "h-9 w-24 sm:w-28 rounded-xl animate-pulse",
                onLightSurface ? "bg-muted" : "bg-white/10",
              )}
              aria-hidden
            />
          ) : isLoggedIn && user ? (
            <Link to="/portal" className={portalChipClass} title={t("home.myPortal")}>
              <NavUserAvatar
                firstName={user.firstName}
                lastName={user.lastName}
                avatarUrl={user.avatarUrl}
                onLightSurface={onLightSurface}
              />
              <span className="hidden sm:inline max-w-[8rem] truncate">{user.firstName}</span>
              <span className="sm:hidden">{t("home.myPortalShort")}</span>
            </Link>
          ) : (
            <>
              <Link
                to="/login"
                className={cn(
                  "hidden sm:inline text-sm font-medium transition-colors",
                  onLightSurface
                    ? "text-muted-foreground hover:text-primary"
                    : "text-white/80 hover:text-white",
                )}
              >
                {t("home.signIn")}
              </Link>
              <Link to="/login" className={authButtonClass}>
                {t("home.hero.signUp")}
              </Link>
            </>
          )}
        </div>
      </div>

      <motion.div
        className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-primary/30 to-transparent"
        animate={{ opacity: navSolid ? 0 : 1 }}
        transition={{ duration: 0.4 }}
        aria-hidden
      />
    </header>
  );
}
