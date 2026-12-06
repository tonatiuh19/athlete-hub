import { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { useTranslation } from "react-i18next";
import { BadgeCheck, CalendarDays, Loader2, LocateFixed, ShieldCheck, Zap } from "lucide-react";
import HeroVideoBackground from "@/components/home/HeroVideoBackground";
import SearchPill from "@/components/search/SearchPill";
import { filterChipClass } from "@/components/search/filterChipClass";
import {
  HERO_TITLE_SENTINEL_ID,
  HOME_HERO_SEARCH_ID,
  HOME_NAV_HEIGHT_PX,
} from "@/components/home/homeNavConstants";
import { useIsDarkTheme } from "@/hooks/use-is-dark-theme";
import { useNearMeNavigate } from "@/hooks/useNearMeNavigate";
import { dateShortcutRange, type DateShortcutId } from "@/utils/eventSearchShortcuts";
import { cn } from "@/lib/utils";

const EASE = [0.22, 1, 0.36, 1] as const;

const fadeUp = (delay = 0) => ({
  initial: { opacity: 0, y: 16 },
  animate: { opacity: 1, y: 0 },
  transition: { duration: 0.6, delay, ease: EASE },
});

const DATE_SHORTCUTS: DateShortcutId[] = ["weekend", "month"];

/**
 * Home hero (Intelivoucher-style): short centered headline, one wide search pill (opens the
 * full-screen search), quick date / near-me chips and a trust strip. Compact so the first
 * card rows show above the fold. On home the navbar search appears only after this scrolls away.
 */
export default function HomeHero() {
  const { t } = useTranslation();
  const isDark = useIsDarkTheme();
  const navigate = useNavigate();
  const { goNearMe, locating } = useNearMeNavigate();

  const goToDate = (id: DateShortcutId) => {
    const { dateFrom, dateTo } = dateShortcutRange(id);
    navigate(`/events?${new URLSearchParams({ dateFrom, dateTo }).toString()}`);
  };

  const chipTone = isDark
    ? "border-white/15 bg-white/[0.06] text-white/90 backdrop-blur-md hover:border-primary/60 hover:bg-white/[0.12]"
    : "bg-background/80";

  // Stable reference so the typewriter loop doesn't restart on every render.
  const typingHints = useMemo(
    () => {
      // A missing key returns the key string — never iterate a string as hints.
      const raw: unknown = t("home.hero.typingHints", { returnObjects: true });
      return Array.isArray(raw) ? raw.filter((h): h is string => typeof h === "string" && h.trim() !== "") : [];
    },
    [t],
  );

  const trust = [
    { icon: ShieldCheck, label: t("home.hero.trustSecure") },
    { icon: Zap, label: t("home.hero.trustInstant") },
    { icon: BadgeCheck, label: t("home.hero.trustOrganizers") },
  ];

  return (
    <section className={cn("relative overflow-hidden", isDark ? "bg-triboo-black" : "bg-background")}>
      {isDark ? (
        <>
          <div className="absolute inset-0 opacity-40" aria-hidden>
            <HeroVideoBackground />
          </div>
          <div className="absolute inset-0 bg-gradient-to-b from-triboo-black/70 via-triboo-black/80 to-background" aria-hidden />
        </>
      ) : (
        <div className="absolute inset-0 bg-gradient-to-b from-secondary/70 to-background" aria-hidden />
      )}
      <motion.div
        className="pointer-events-none absolute left-1/2 top-0 h-[420px] w-[900px] -translate-x-1/2 rounded-full bg-[radial-gradient(closest-side,hsl(var(--primary)/0.28),transparent)] blur-2xl"
        initial={{ opacity: 0, scale: 0.8 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 1.4, ease: EASE }}
        aria-hidden
      />

      <div
        className="relative z-10 mx-auto flex w-full max-w-4xl flex-col items-center px-4 pb-10 text-center md:pb-14"
        style={{ paddingTop: `calc(${HOME_NAV_HEIGHT_PX}px + 2.25rem)` }}
      >
        <span id={HERO_TITLE_SENTINEL_ID} className="pointer-events-none absolute left-0 top-0 h-px w-full" aria-hidden />

        <motion.h1
          {...fadeUp(0.05)}
          className={cn(
            "text-[2.15rem] font-black leading-[1] tracking-[-0.035em] sm:text-5xl md:text-6xl",
            isDark ? "text-white" : "text-foreground",
          )}
        >
          {t("home.hero.compactTitle")}{" "}
          <span className="triboo-shimmer-text">{t("home.hero.compactTitleHighlight")}</span>
        </motion.h1>
        <motion.p
          {...fadeUp(0.12)}
          className={cn("mt-3 max-w-xl text-sm md:mt-4 md:text-lg", isDark ? "text-white/65" : "text-muted-foreground")}
        >
          {t("home.hero.searchSubtitle")}
        </motion.p>

        <motion.div
          {...fadeUp(0.2)}
          id={HOME_HERO_SEARCH_ID}
          className="mt-6 w-full max-w-2xl md:mt-8"
        >
          <SearchPill
            size="lg"
            tone={isDark ? "glass" : "solid"}
            className="shadow-xl"
            typingHints={typingHints}
          />
        </motion.div>

        <motion.div {...fadeUp(0.28)} className="mt-4 flex flex-wrap justify-center gap-2">
          {DATE_SHORTCUTS.map((id) => (
            <button key={id} type="button" onClick={() => goToDate(id)} className={cn(filterChipClass(false), chipTone)}>
              <CalendarDays className="h-3.5 w-3.5 text-primary" />
              {t(`globalSearch.date.${id}`)}
            </button>
          ))}
          <button
            type="button"
            onClick={goNearMe}
            disabled={locating}
            className={cn(filterChipClass(false), chipTone, "disabled:opacity-70")}
          >
            {locating ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
            ) : (
              <LocateFixed className="h-3.5 w-3.5 text-primary" />
            )}
            {t("home.hero.nearMe")}
          </button>
        </motion.div>

        <motion.ul
          {...fadeUp(0.36)}
          className={cn(
            "mt-6 hidden flex-wrap justify-center gap-x-6 gap-y-2 text-xs sm:flex md:mt-8",
            isDark ? "text-white/55" : "text-muted-foreground",
          )}
        >
          {trust.map(({ icon: Icon, label }) => (
            <li key={label} className="inline-flex items-center gap-1.5">
              <Icon className="h-4 w-4 text-primary" />
              {label}
            </li>
          ))}
        </motion.ul>
      </div>
    </section>
  );
}
