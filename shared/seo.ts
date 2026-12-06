/**
 * SEO source of truth shared by the server (head injection for crawlers / link previews,
 * sitemap, OG cards) and the client (MetaHelmet keeps <head> in sync on SPA navigation).
 *
 * Language strategy: Spanish (es-MX) is the default and canonical; English lives at the same
 * path with `?lang=en`. hreflang: es-MX → bare URL, en → ?lang=en, x-default → bare URL.
 * Vanity event hosts ({sub}.triboosport.com) always canonicalize to the main domain.
 */

export type SeoLang = "es" | "en";

export const SEO_ORIGIN = "https://www.triboosport.com";
export const SEO_SITE_NAME = "Triboo Sport";
export const SEO_TWITTER = "@TribooSport";
export const SEO_DEFAULT_IMAGE =
  "https://disruptinglabs.com/data/athlete-hub/assets/images/og/triboo-sport-share.jpg";
export const SEO_LOGO = `${SEO_ORIGIN}/brand/logos/triboo_logo_orange.png`;

export const OG_LOCALES: Record<SeoLang, string> = { es: "es_MX", en: "en_US" };
export const HTML_LANGS: Record<SeoLang, string> = { es: "es-MX", en: "en" };

export function seoLangFromQuery(value: unknown): SeoLang {
  return String(value ?? "").toLowerCase().startsWith("en") ? "en" : "es";
}

/** Absolute URL for a path in a language (es = bare canonical, en = ?lang=en). */
export function seoUrl(path: string, lang: SeoLang = "es"): string {
  const clean = path === "/" ? "/" : path.replace(/\/+$/, "");
  return `${SEO_ORIGIN}${clean}${lang === "en" ? `${clean.includes("?") ? "&" : "?"}lang=en` : ""}`;
}

export function truncateSeoText(text: string, max = 160): string {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).replace(/[,.;:—-]+$/, "")}…`;
}

/** Strip tags / entities from rich HTML (event descriptions) for meta text. */
export function plainTextFromHtml(html: string | null | undefined): string {
  return String(html ?? "")
    .replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

export interface SeoMeta {
  /** Path without query (e.g. /events/foo). */
  path: string;
  lang: SeoLang;
  title: string;
  description: string;
  image?: string | null;
  imageAlt?: string;
  imageWidth?: number;
  imageHeight?: number;
  ogType?: "website" | "article";
  noindex?: boolean;
  /** Emit hreflang alternates (public, bilingual pages). */
  alternates?: boolean;
  /** Canonical override (absolute); default seoUrl(path, lang). */
  canonical?: string;
  publishedTime?: string | null;
  modifiedTime?: string | null;
  jsonLd?: Record<string, unknown>[];
  /** HTTP status the page should be served with. */
  status?: 200 | 404 | 410;
}

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** JSON-LD safe for inline <script> (no </script> breakout). */
export function jsonLdScript(items: Record<string, unknown>[]): string {
  const graph = items.length === 1 ? { "@context": "https://schema.org", ...items[0] } : { "@context": "https://schema.org", "@graph": items };
  return JSON.stringify(graph).replace(/</g, "\\u003c");
}

/**
 * Every SEO <head> tag for a page. `data-rh="true"` lets react-helmet-async take the tags over on
 * hydration / navigation instead of duplicating them.
 */
export function renderSeoHead(meta: SeoMeta): string {
  const lang = meta.lang;
  const title = esc(meta.title);
  const description = esc(truncateSeoText(meta.description));
  const canonical = meta.canonical ?? seoUrl(meta.path, lang);
  const image = meta.image || SEO_DEFAULT_IMAGE;
  const robots = meta.noindex ? "noindex, nofollow" : "index, follow, max-image-preview:large, max-snippet:-1";
  const r = 'data-rh="true"';
  const tags = [
    `<title ${r}>${title}</title>`,
    `<meta ${r} name="description" content="${description}" />`,
    `<meta ${r} name="robots" content="${robots}" />`,
  ];
  if (!meta.noindex) {
    tags.push(`<link ${r} rel="canonical" href="${esc(canonical)}" />`);
    if (meta.alternates) {
      tags.push(
        `<link ${r} rel="alternate" hreflang="es-MX" href="${esc(seoUrl(meta.path, "es"))}" />`,
        `<link ${r} rel="alternate" hreflang="en" href="${esc(seoUrl(meta.path, "en"))}" />`,
        `<link ${r} rel="alternate" hreflang="x-default" href="${esc(seoUrl(meta.path, "es"))}" />`,
      );
    }
  }
  tags.push(
    `<meta ${r} property="og:site_name" content="${SEO_SITE_NAME}" />`,
    `<meta ${r} property="og:type" content="${meta.ogType ?? "website"}" />`,
    `<meta ${r} property="og:url" content="${esc(canonical)}" />`,
    `<meta ${r} property="og:title" content="${title}" />`,
    `<meta ${r} property="og:description" content="${description}" />`,
    `<meta ${r} property="og:locale" content="${OG_LOCALES[lang]}" />`,
    `<meta ${r} property="og:locale:alternate" content="${OG_LOCALES[lang === "es" ? "en" : "es"]}" />`,
    `<meta ${r} property="og:image" content="${esc(image)}" />`,
    `<meta ${r} property="og:image:secure_url" content="${esc(image)}" />`,
    `<meta ${r} property="og:image:width" content="${meta.imageWidth ?? 1200}" />`,
    `<meta ${r} property="og:image:height" content="${meta.imageHeight ?? 630}" />`,
    `<meta ${r} property="og:image:alt" content="${esc(meta.imageAlt ?? meta.title)}" />`,
    `<meta ${r} name="twitter:card" content="summary_large_image" />`,
    `<meta ${r} name="twitter:site" content="${SEO_TWITTER}" />`,
    `<meta ${r} name="twitter:title" content="${title}" />`,
    `<meta ${r} name="twitter:description" content="${description}" />`,
    `<meta ${r} name="twitter:image" content="${esc(image)}" />`,
    `<meta ${r} name="twitter:image:alt" content="${esc(meta.imageAlt ?? meta.title)}" />`,
  );
  if (meta.ogType === "article" && meta.publishedTime) {
    tags.push(`<meta ${r} property="article:published_time" content="${esc(meta.publishedTime)}" />`);
  }
  if (meta.ogType === "article" && meta.modifiedTime) {
    tags.push(`<meta ${r} property="article:modified_time" content="${esc(meta.modifiedTime)}" />`);
  }
  if (meta.jsonLd?.length) {
    tags.push(`<script ${r} type="application/ld+json">${jsonLdScript(meta.jsonLd)}</script>`);
  }
  return tags.join("\n    ");
}

/** Event page title (same on server head and client MetaHelmet; site suffix added separately). */
export function eventSeoTitle(title: string, city: string | null | undefined, lang: SeoLang): string {
  const where = city ? ` ${lang === "es" ? "en" : "in"} ${city}` : "";
  return `${title}${where} · ${lang === "es" ? "Inscripciones" : "Registration"}`;
}

/** Generated 1200×630 share card for events without their own image. */
export function eventOgImageUrl(slug: string): string {
  return `${SEO_ORIGIN}/api/og/events/${encodeURIComponent(slug)}.png`;
}

// ── Structured data ──────────────────────────────────────────────────────────

export const ORGANIZATION_LD: Record<string, unknown> = {
  "@type": "Organization",
  "@id": `${SEO_ORIGIN}/#org`,
  name: SEO_SITE_NAME,
  url: SEO_ORIGIN,
  logo: SEO_LOGO,
  address: { "@type": "PostalAddress", addressCountry: "MX" },
};

export const WEBSITE_LD: Record<string, unknown> = {
  "@type": "WebSite",
  "@id": `${SEO_ORIGIN}/#website`,
  url: SEO_ORIGIN,
  name: SEO_SITE_NAME,
  inLanguage: ["es-MX", "en"],
  publisher: { "@id": `${SEO_ORIGIN}/#org` },
  potentialAction: {
    "@type": "SearchAction",
    target: { "@type": "EntryPoint", urlTemplate: `${SEO_ORIGIN}/events?q={search_term_string}` },
    "query-input": "required name=search_term_string",
  },
};

export function breadcrumbLd(items: Array<[string, string]>): Record<string, unknown> {
  return {
    "@type": "BreadcrumbList",
    itemListElement: items.map(([name, path], i) => ({
      "@type": "ListItem",
      position: i + 1,
      name,
      item: seoUrl(path),
    })),
  };
}

export interface SportsEventLdInput {
  slug: string;
  title: string;
  description: string;
  startDate: string;
  endDate?: string | null;
  status?: string | null;
  image?: string | null;
  sportName?: string | null;
  locationName?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
  address?: string | null;
  lat?: number | null;
  lng?: number | null;
  organizerName?: string | null;
  organizerUrl?: string | null;
  /** Paid categories (cents) — becomes AggregateOffer / Offer. */
  pricesCents?: number[];
  currency?: string;
  soldOut?: boolean;
  registrationOpensAt?: string | null;
}

/** Google Event rich-result shape (name, startDate, location required; offers/organizer/image recommended). */
export function buildSportsEventLd(e: SportsEventLdInput): Record<string, unknown> {
  const url = seoUrl(`/events/${e.slug}`);
  const prices = (e.pricesCents ?? []).filter((p) => Number.isFinite(p) && p >= 0);
  const currency = e.currency || "MXN";
  const availability = e.soldOut ? "https://schema.org/SoldOut" : "https://schema.org/InStock";
  const money = (c: number) => (c / 100).toFixed(2);
  const offers =
    prices.length === 0
      ? undefined
      : prices.length === 1
        ? {
            "@type": "Offer",
            url,
            price: money(prices[0]),
            priceCurrency: currency,
            availability,
            ...(e.registrationOpensAt ? { validFrom: e.registrationOpensAt } : {}),
          }
        : {
            "@type": "AggregateOffer",
            url,
            lowPrice: money(Math.min(...prices)),
            highPrice: money(Math.max(...prices)),
            offerCount: prices.length,
            priceCurrency: currency,
            availability,
            ...(e.registrationOpensAt ? { validFrom: e.registrationOpensAt } : {}),
          };
  return {
    "@type": "SportsEvent",
    "@id": `${url}#event`,
    name: e.title,
    description: truncateSeoText(e.description, 500),
    url,
    startDate: e.startDate,
    ...(e.endDate ? { endDate: e.endDate } : {}),
    eventStatus:
      e.status === "cancelled" ? "https://schema.org/EventCancelled" : "https://schema.org/EventScheduled",
    eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
    ...(e.image ? { image: [e.image] } : {}),
    ...(e.sportName ? { sport: e.sportName } : {}),
    location: {
      "@type": "Place",
      name: e.locationName || e.city || "México",
      address: {
        "@type": "PostalAddress",
        ...(e.address ? { streetAddress: e.address } : {}),
        ...(e.city ? { addressLocality: e.city } : {}),
        ...(e.state ? { addressRegion: e.state } : {}),
        addressCountry: e.country || "MX",
      },
      ...(e.lat != null && e.lng != null ? { geo: { "@type": "GeoCoordinates", latitude: e.lat, longitude: e.lng } } : {}),
    },
    ...(e.organizerName
      ? { organizer: { "@type": "Organization", name: e.organizerName, ...(e.organizerUrl ? { url: e.organizerUrl } : {}) } }
      : {}),
    ...(offers ? { offers } : {}),
  };
}

// ── Static public pages ──────────────────────────────────────────────────────

export interface StaticSeoPage {
  path: string;
  priority: number;
  changefreq: "daily" | "weekly" | "monthly" | "yearly";
  copy: Record<SeoLang, { title: string; description: string }>;
  jsonLd?: (lang: SeoLang) => Record<string, unknown>[];
}

export const STATIC_SEO_PAGES: StaticSeoPage[] = [
  {
    path: "/",
    priority: 1,
    changefreq: "daily",
    copy: {
      es: {
        title: "Triboo Sport — Inscripciones a carreras, triatlones y eventos deportivos en México",
        description:
          "Encuentra e inscríbete a maratones, medios maratones, trail, triatlones y ciclismo en México. Pago con tarjeta, OXXO o SPEI y tu número de corredor al instante.",
      },
      en: {
        title: "Triboo Sport — Race & sports event registration in Mexico",
        description:
          "Find and register for marathons, half marathons, trail runs, triathlons and cycling events in Mexico. Pay by card, OXXO or SPEI and get your bib instantly.",
      },
    },
    jsonLd: () => [ORGANIZATION_LD, WEBSITE_LD],
  },
  {
    path: "/events",
    priority: 0.9,
    changefreq: "daily",
    copy: {
      es: {
        title: "Próximas carreras y eventos deportivos en México · Triboo Sport",
        description:
          "Calendario de carreras, trail, triatlones y eventos deportivos en México. Filtra por deporte, ciudad y fecha e inscríbete en minutos.",
      },
      en: {
        title: "Upcoming races & sports events in Mexico · Triboo Sport",
        description:
          "Calendar of running, trail, triathlon and sports events in Mexico. Filter by sport, city and date and register in minutes.",
      },
    },
    jsonLd: (lang) => [breadcrumbLd([[lang === "es" ? "Inicio" : "Home", "/"], [lang === "es" ? "Eventos" : "Events", "/events"]])],
  },
  {
    path: "/organizers/start",
    priority: 0.8,
    changefreq: "monthly",
    copy: {
      es: {
        title: "Organiza tu evento deportivo con Triboo Sport",
        description:
          "Inscripciones en línea, cobros con tarjeta, OXXO y SPEI, check-in con QR y resultados para tu carrera o evento deportivo. Sin mensualidades.",
      },
      en: {
        title: "Host your sports event with Triboo Sport",
        description:
          "Online registration, card / OXXO / SPEI payments, QR check-in and results for your race or sports event. No monthly fees.",
      },
    },
  },
  {
    path: "/organizers/pricing",
    priority: 0.8,
    changefreq: "monthly",
    copy: {
      es: {
        title: "Precios para organizadores: 3.5% + $10 por boleto · Triboo Sport",
        description:
          "Comisión transparente por boleto vendido, procesamiento de pago a costo e IVA desglosado. Calcula cuánto recibes por inscripción.",
      },
      en: {
        title: "Organizer pricing: 3.5% + MX$10 per ticket · Triboo Sport",
        description:
          "Transparent per-ticket fee, payment processing at cost and IVA itemized. Calculate what you receive per registration.",
      },
    },
  },
  {
    path: "/communities",
    priority: 0.6,
    changefreq: "weekly",
    copy: {
      es: { title: "Comunidades y equipos deportivos · Triboo Sport", description: "Encuentra clubes y equipos de corredores, ciclistas y triatletas en México y únete a su comunidad." },
      en: { title: "Sports communities & teams · Triboo Sport", description: "Find running, cycling and triathlon clubs and teams in Mexico and join their community." },
    },
  },
  {
    path: "/blog",
    priority: 0.6,
    changefreq: "weekly",
    copy: {
      es: { title: "Blog: entrenamiento, carreras y consejos · Triboo Sport", description: "Guías de entrenamiento, consejos para tu próxima carrera y noticias del deporte en México." },
      en: { title: "Blog: training, races and tips · Triboo Sport", description: "Training guides, tips for your next race and sports news from Mexico." },
    },
  },
  {
    path: "/about",
    priority: 0.4,
    changefreq: "yearly",
    copy: {
      es: { title: "Nosotros · Triboo Sport", description: "Triboo Sport es la plataforma mexicana de inscripciones y operación de eventos deportivos." },
      en: { title: "About · Triboo Sport", description: "Triboo Sport is the Mexican platform for sports event registration and operations." },
    },
  },
  {
    path: "/help",
    priority: 0.4,
    changefreq: "monthly",
    copy: {
      es: { title: "Ayuda y preguntas frecuentes · Triboo Sport", description: "Respuestas sobre inscripciones, pagos, reembolsos, check-in y cuentas en Triboo Sport." },
      en: { title: "Help & FAQ · Triboo Sport", description: "Answers about registrations, payments, refunds, check-in and accounts on Triboo Sport." },
    },
  },
  {
    path: "/contact",
    priority: 0.3,
    changefreq: "yearly",
    copy: {
      es: { title: "Contacto · Triboo Sport", description: "Escríbenos para soporte a atletas u organizadores de eventos deportivos." },
      en: { title: "Contact · Triboo Sport", description: "Get in touch for athlete or sports event organizer support." },
    },
  },
];

/** Routes that must never be indexed (served with noindex). */
export function isPrivateSeoPath(pathname: string): boolean {
  return /^\/(staff|portal|admin|login|sso-callback)(\/|$)/.test(pathname) || pathname.startsWith("/events/sim/");
}
