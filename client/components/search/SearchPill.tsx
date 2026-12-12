import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useAppDispatch } from "@/store/hooks";
import { openGlobalSearch } from "@/store/slices/globalSearchSlice";
import { cn } from "@/lib/utils";

export interface SearchPillProps {
  /** Text shown in the pill (e.g. the active query). Falls back to the placeholder. */
  label?: string;
  size?: "sm" | "md" | "lg";
  /** "glass" for dark imagery (hero over video), "solid" for page surfaces. */
  tone?: "solid" | "glass";
  showShortcut?: boolean;
  /** Example searches typed out and erased in a loop (placeholder only; static when reduced motion). */
  typingHints?: string[];
  className?: string;
}

const TYPE_MS = 70;
const ERASE_MS = 35;
const HOLD_MS = 1600;

/** Typewriter loop over `hints`; returns the visible text ("" when disabled). */
function useTypingHint(hints: string[] | undefined, enabled: boolean): string {
  const [text, setText] = useState("");
  const [index, setIndex] = useState(0);
  const [erasing, setErasing] = useState(false);

  useEffect(() => {
    if (!enabled || !hints?.length) return;
    const target = hints[index % hints.length];
    let delay = erasing ? ERASE_MS : TYPE_MS;
    if (!erasing && text === target) delay = HOLD_MS;
    const id = window.setTimeout(() => {
      if (!erasing && text === target) setErasing(true);
      else if (erasing && text === "") {
        setErasing(false);
        setIndex((i) => (i + 1) % hints.length);
      } else setText(erasing ? target.slice(0, text.length - 1) : target.slice(0, text.length + 1));
    }, delay);
    return () => window.clearTimeout(id);
  }, [enabled, hints, index, erasing, text]);

  return text;
}

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Looks like a search field, opens the full-screen search.
 * Uses the I-beam cursor like a real input; only the inline CTA shows the pointer.
 */
export default function SearchPill({
  label,
  size = "md",
  tone = "solid",
  showShortcut = false,
  typingHints,
  className,
}: SearchPillProps) {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const [reducedMotion] = useState(prefersReducedMotion);
  const typing = !label && !!typingHints?.length && !reducedMotion;
  const typed = useTypingHint(typingHints, typing);

  return (
    <button
      type="button"
      onClick={() => dispatch(openGlobalSearch())}
      aria-haspopup="dialog"
      className={cn(
        "group relative flex w-full min-w-0 cursor-text items-center gap-2.5 rounded-full border text-left transition-all duration-300 touch-manipulation active:scale-[0.99]",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60",
        size === "sm" && "h-10 px-3.5 text-sm",
        size === "md" && "h-12 px-4 text-sm",
        size === "lg" && "h-14 px-5 text-base sm:h-16 sm:px-6",
        tone === "solid"
          ? "border-border bg-card/90 text-muted-foreground shadow-sm hover:border-primary/45 hover:shadow-glow-triboo"
          : "border-white/20 bg-white/10 text-white/80 backdrop-blur-xl hover:border-primary/60 hover:bg-white/15",
        className,
      )}
    >
      <Search
        className={cn("shrink-0 text-primary", size === "lg" ? "h-5 w-5" : "h-4 w-4")}
        aria-hidden
      />
      <span className={cn("min-w-0 flex-1 truncate", label && (tone === "solid" ? "text-foreground" : "text-white"))}>
        {label ? (
          label
        ) : typing ? (
          <span aria-hidden>
            {typed || "\u00a0"}
            <span className="ml-0.5 inline-block h-[1.1em] w-[2px] translate-y-[0.2em] animate-pulse bg-primary" />
          </span>
        ) : (
          t("globalSearch.placeholder")
        )}
        {typing ? <span className="sr-only">{t("globalSearch.placeholder")}</span> : null}
      </span>
      {showShortcut ? (
        <kbd
          className={cn(
            "hidden shrink-0 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold lg:inline",
            tone === "solid" ? "border-border bg-muted text-muted-foreground" : "border-white/20 text-white/70",
          )}
        >
          ⌘K
        </kbd>
      ) : null}
      {size === "lg" ? (
        <span className="btn-primary hidden h-10 shrink-0 cursor-pointer items-center rounded-full px-5 text-sm font-bold sm:inline-flex sm:h-11">
          {t("home.hero.searchCta")}
        </span>
      ) : null}
    </button>
  );
}
