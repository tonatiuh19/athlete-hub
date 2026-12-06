export type EventPreviewColorScheme = "light" | "dark";

/** Initial athlete-page preview scheme from resolved portal/html theme. */
export function resolveEventPreviewScheme(
  resolvedTheme: string | null | undefined,
): EventPreviewColorScheme {
  return resolvedTheme === "dark" ? "dark" : "light";
}

export function readEventPreviewSchemeFromDocument(): EventPreviewColorScheme {
  if (typeof document === "undefined") return "light";
  return document.documentElement.classList.contains("dark") ? "dark" : "light";
}
