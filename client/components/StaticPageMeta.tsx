import { useTranslation } from "react-i18next";
import MetaHelmet from "@/components/MetaHelmet";
import { STATIC_SEO_PAGES, type SeoLang } from "@shared/seo";

/**
 * <head> for static public pages from the shared SEO copy (shared/seo.ts) — exactly what the
 * server renders for crawlers, so hydration never swaps in different titles or drops JSON-LD.
 */
export default function StaticPageMeta({ path }: { path: string }) {
  const { i18n } = useTranslation();
  const lang: SeoLang = i18n.language?.startsWith("en") ? "en" : "es";
  const page = STATIC_SEO_PAGES.find((p) => p.path === path);
  if (!page) return null;
  return (
    <MetaHelmet
      title={page.copy[lang].title}
      withSiteSuffix={false}
      description={page.copy[lang].description}
      path={path}
      alternateLocales
      jsonLd={page.jsonLd?.(lang)}
    />
  );
}
