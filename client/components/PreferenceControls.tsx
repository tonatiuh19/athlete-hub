import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Globe, Laptop, Loader2, Moon, Palette, Sun } from "lucide-react";
import { LOCALE_LABELS, SUPPORTED_LOCALES, type AppLocale } from "@shared/i18n";
import { SUPPORTED_THEMES, type AppTheme } from "@shared/theme";
import SegmentedChoice, { type SegmentedChoiceOption } from "@/components/ui/segmented-choice";
import { usePreferences } from "@/hooks/usePreferences";
import { cn } from "@/lib/utils";

const THEME_ICONS: Record<AppTheme, typeof Sun> = { light: Sun, dark: Moon, system: Laptop };

interface PreferenceControlsProps {
  /** "footer": compact row (guests + signed-in on public pages); "card": labeled settings section. */
  variant?: "footer" | "card";
  className?: string;
}

/**
 * Language + theme selector — the only UI for these preferences (footer and the
 * Profile / Settings pages). Saves through usePreferences (account-aware, rolls back on error).
 */
export default function PreferenceControls({ variant = "card", className }: PreferenceControlsProps) {
  const { t } = useTranslation();
  const { realm, theme, locale, setThemePref, setLocalePref, savingTheme, savingLang } = usePreferences();
  const langLabelId = useId();
  const themeLabelId = useId();
  const compact = variant === "footer";

  const langOptions: SegmentedChoiceOption<AppLocale>[] = SUPPORTED_LOCALES.map((l) => ({
    value: l,
    label: compact ? l.toUpperCase() : LOCALE_LABELS[l],
  }));
  const themeOptions: SegmentedChoiceOption<AppTheme>[] = SUPPORTED_THEMES.map((th) => {
    const Icon = THEME_ICONS[th];
    return {
      value: th,
      icon: <Icon className="h-3.5 w-3.5" aria-hidden />,
      label: compact ? <span className="sr-only">{t(`preferences.themeOption.${th}`)}</span> : t(`preferences.themeOption.${th}`),
    };
  });

  if (compact) {
    // One glass capsule: [🌐 ES | EN] ┃ [☀ ☾ 💻] — pill segments, active one glows.
    const pill =
      "gap-0.5 rounded-full border-0 bg-transparent p-0 [&_button]:min-h-8 [&_button]:rounded-full [&_button]:px-3 [&_button]:py-1 [&_button]:text-xs [&_button]:font-semibold [&_button[aria-checked=true]]:bg-primary [&_button[aria-checked=true]]:text-primary-foreground [&_button[aria-checked=true]]:shadow-glow-triboo [&_button[aria-checked=true]]:ring-0";
    return (
      <div
        className={cn(
          "inline-flex items-center gap-1.5 rounded-full border border-border bg-background/60 p-1 pl-3 shadow-sm backdrop-blur",
          className,
        )}
      >
        <Globe className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
        <span className="sr-only" id={langLabelId}>
          {t("preferences.language")}
        </span>
        <SegmentedChoice
          aria-labelledby={langLabelId}
          value={locale}
          options={langOptions}
          onChange={(v) => void setLocalePref(v)}
          className={pill}
        />
        <span className="mx-1 h-5 w-px bg-border" aria-hidden />
        <span className="sr-only" id={themeLabelId}>
          {t("preferences.theme")}
        </span>
        <SegmentedChoice
          aria-labelledby={themeLabelId}
          value={theme}
          options={themeOptions}
          onChange={(v) => void setThemePref(v)}
          className={cn(pill, "[&_button]:px-2.5")}
        />
      </div>
    );
  }

  return (
    <section className={cn("card-sport space-y-5 p-6", className)} aria-labelledby={`${langLabelId}-title`}>
      <div>
        <h2 id={`${langLabelId}-title`} className="text-base font-bold text-foreground">
          {t("preferences.title")}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {realm === "guest" ? t("preferences.hintDevice") : t("preferences.hintAccount")}
        </p>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <p id={langLabelId} className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <Globe className="h-4 w-4 text-primary" aria-hidden />
            {t("preferences.language")}
          </p>
          {savingLang ? <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label={t("preferences.saving")} /> : null}
        </div>
        <SegmentedChoice
          aria-labelledby={langLabelId}
          value={locale}
          options={langOptions}
          onChange={(v) => void setLocalePref(v)}
        />
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <p id={themeLabelId} className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <Palette className="h-4 w-4 text-primary" aria-hidden />
            {t("preferences.theme")}
          </p>
          {savingTheme ? <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label={t("preferences.saving")} /> : null}
        </div>
        <SegmentedChoice
          aria-labelledby={themeLabelId}
          value={theme}
          options={themeOptions}
          onChange={(v) => void setThemePref(v)}
        />
        {theme === "system" ? (
          <p className="text-xs text-muted-foreground">{t("preferences.systemHint")}</p>
        ) : null}
      </div>
    </section>
  );
}
