import { Laptop, Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import { normalizeTheme, type AppTheme } from "@shared/theme";
import { nextAppTheme } from "@shared/themePreference";
import { useThemePersistence } from "@/hooks/use-theme-persistence";

interface ThemeToggleProps {
  variant?: "default" | "compact" | "ghost" | "nav";
  className?: string;
  /** Override default route-aware persistence (staff portal context). */
  onThemeChange?: (theme: AppTheme) => void;
}

function themeIcon(theme: AppTheme) {
  switch (theme) {
    case "light":
      return Sun;
    case "dark":
      return Moon;
    default:
      return Laptop;
  }
}

function themeLabelKey(theme: AppTheme): "light" | "dark" | "system" {
  return theme === "light" || theme === "dark" ? theme : "system";
}

export default function ThemeToggle({
  variant = "default",
  className = "",
  onThemeChange,
}: ThemeToggleProps) {
  const { theme, resolvedTheme } = useTheme();
  const { t } = useTranslation();
  const persistTheme = useThemePersistence();
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  const currentTheme = normalizeTheme(theme ?? resolvedTheme ?? "system");
  const Icon = themeIcon(currentTheme);
  const labelKey = themeLabelKey(currentTheme);

  const cycle = () => {
    const next = nextAppTheme(currentTheme);
    const apply = onThemeChange ?? persistTheme;
    apply(next);
  };

  const base =
    variant === "compact"
      ? "h-8 w-8 rounded-lg"
      : variant === "ghost" || variant === "nav"
        ? "h-9 w-9 rounded-xl"
        : "px-3 py-2 text-sm rounded-xl";

  const navStyles =
    variant === "nav"
      ? "border border-white/15 bg-white/[0.08] text-white hover:border-primary/50 hover:bg-white/[0.12]"
      : "border border-border bg-card/60 hover:border-primary/40 hover:bg-primary/5 text-muted-foreground hover:text-primary";

  if (!mounted) {
    return (
      <span
        className={cn("inline-flex shrink-0 items-center justify-center", base, className)}
        aria-hidden
      />
    );
  }

  return (
    <button
      type="button"
      onClick={cycle}
      title={t(`common.theme.${labelKey}`)}
      aria-label={t(`common.theme.${labelKey}`)}
      className={cn(
        "inline-flex items-center justify-center transition-all",
        navStyles,
        base,
        className,
      )}
    >
      <Icon className="h-4 w-4" />
    </button>
  );
}
