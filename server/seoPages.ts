/**
 * Server-side SEO: per-URL <head> for crawlers and link previews (WhatsApp, Facebook, X, Slack…),
 * dynamic sitemap.xml / robots.txt, and generated 1200×630 event share cards.
 * Same HTML for people and bots (no cloaking): the SPA boots on top and MetaHelmet takes over.
 */
import { fromPriceCategories } from "../shared/eventPriceDisplay.js";
import fs from "node:fs";
import path from "node:path";
import type { Pool, RowDataPacket } from "mysql2/promise";
import { parseEventSubdomainFromHost } from "../shared/eventSubdomain.js";
import {
  ORGANIZATION_LD,
  SEO_ORIGIN,
  SEO_SITE_NAME,
  STATIC_SEO_PAGES,
  breadcrumbLd,
  buildSportsEventLd,
  eventOgImageUrl,
  eventSeoTitle,
  isPrivateSeoPath,
  plainTextFromHtml,
  renderSeoHead,
  seoUrl,
  truncateSeoText,
  HTML_LANGS,
  type SeoLang,
  type SeoMeta,
} from "../shared/seo.js";


const absoluteImage = (url: string | null | undefined): string | null => {
  const u = String(url ?? "").trim();
  if (!u) return null;
  if (/^https?:\/\//i.test(u)) return u;
  return `${SEO_ORIGIN}${u.startsWith("/") ? "" : "/"}${u}`;
};

function formatEventDate(value: unknown, lang: SeoLang, timeZone = "America/Mexico_City"): string {
  const d = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat(lang === "es" ? "es-MX" : "en-US", { day: "numeric", month: "long", year: "numeric", timeZone }).format(d);
}

const iso = (value: unknown): string | null => {
  if (value == null) return null;
  const d = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

export interface SeoEventRow extends RowDataPacket {
  slug: string;
  title: string;
  short_description: string | null;
  description: string | null;
  hero_image_url: string | null;
  banner_image_url: string | null;
  start_date: Date | string;
  end_date: Date | string | null;
  registration_opens_at: Date | string | null;
  status: string;
  visibility: string;
  timezone: string | null;
  location_name: string | null;
  location_address: string | null;
  location_city: string | null;
  location_state: string | null;
  location_country: string | null;
  location_lat: number | string | null;
  location_lng: number | string | null;
  updated_at: Date | string;
  sport_name: string | null;
  organizer_name: string | null;
}

const EVENT_SELECT = `SELECT e.slug, e.title, e.short_description, e.description, e.hero_image_url, e.banner_image_url,
        e.start_date, e.end_date, e.registration_opens_at, e.status, e.visibility, e.timezone,
        e.location_name, e.location_address, e.location_city, e.location_state, e.location_country,
        e.location_lat, e.location_lng, e.updated_at, st.name AS sport_name, o.name AS organizer_name
   FROM events e
   JOIN sport_types st ON st.id = e.sport_type_id
   JOIN organizers o ON o.id = e.organizer_id
  WHERE e.deleted_at IS NULL AND e.is_simulation = 0`;

export async function loadSeoEvent(
  pool: Pool,
  by: { slug?: string; subdomain?: string },
): Promise<SeoEventRow | null> {
  const [rows] = await pool.query<SeoEventRow[]>(
    `${EVENT_SELECT} AND ${by.subdomain ? "e.subdomain = ?" : "e.slug = ?"}
     ORDER BY e.id DESC LIMIT 1`,
    [by.subdomain ?? by.slug],
  );
  return rows[0] ?? null;
}

function eventDescription(ev: SeoEventRow, lang: SeoLang): string {
  const own = ev.short_description?.trim() || plainTextFromHtml(ev.description);
  if (own) return own;
  const date = formatEventDate(ev.start_date, lang, ev.timezone ?? undefined);
  const where = [ev.location_city, ev.location_state].filter(Boolean).join(", ");
  return lang === "es"
    ? `Inscríbete a ${ev.title}${date ? ` el ${date}` : ""}${where ? ` en ${where}` : ""}. Pago con tarjeta, OXXO o SPEI en Triboo Sport.`
    : `Register for ${ev.title}${date ? ` on ${date}` : ""}${where ? ` in ${where}` : ""}. Pay by card, OXXO or SPEI on Triboo Sport.`;
}

async function eventMeta(pool: Pool, ev: SeoEventRow, lang: SeoLang): Promise<SeoMeta> {
  const [cats] = await pool.query<RowDataPacket[]>(
    `SELECT id, name, price_group, sort_order, registration_opens_at, registration_closes_at,
            price_cents, capacity, sold_count, currency FROM event_categories
     WHERE event_id = (SELECT id FROM events WHERE slug = ? AND deleted_at IS NULL ORDER BY id DESC LIMIT 1) AND is_active = 1
     ORDER BY sort_order ASC, id ASC`,
    [ev.slug],
  );
  // Offers = list prices athletes can buy now (same rule as the page "Desde" and marketplace):
  // closed stages and future (unrevealed) tiers dropped.
  const isoOrNull = (v: unknown) => (v instanceof Date ? v.toISOString() : v ? String(v) : null);
  const offerCats = fromPriceCategories(
      cats.map((c) => ({
        id: Number(c.id),
        name: String(c.name),
        price_group: c.price_group ? String(c.price_group) : null,
        sort_order: Number(c.sort_order ?? 0),
        price_cents: Number(c.price_cents),
        registration_opens_at: isoOrNull(c.registration_opens_at),
        registration_closes_at: isoOrNull(c.registration_closes_at),
      })),
  );
  const ownImage = absoluteImage(ev.banner_image_url || ev.hero_image_url);
  const image = ownImage ?? eventOgImageUrl(ev.slug);
  const description = eventDescription(ev, lang);
  const indexable =
    (ev.status === "published" || ev.status === "completed" || ev.status === "cancelled") && ev.visibility === "public";
  const soldOut =
    cats.length > 0 && cats.every((c) => c.capacity != null && Number(c.sold_count) >= Number(c.capacity));
  return {
    path: `/events/${ev.slug}`,
    lang,
    title: `${eventSeoTitle(ev.title, ev.location_city, lang)} · ${SEO_SITE_NAME}`,
    description,
    image,
    imageAlt: ev.title,
    ogType: "website",
    noindex: !indexable,
    alternates: indexable,
    modifiedTime: iso(ev.updated_at),
    jsonLd: [
      buildSportsEventLd({
        slug: ev.slug,
        title: ev.title,
        description,
        startDate: iso(ev.start_date) ?? String(ev.start_date),
        endDate: iso(ev.end_date),
        status: ev.status,
        image,
        sportName: ev.sport_name,
        locationName: ev.location_name,
        city: ev.location_city,
        state: ev.location_state,
        country: ev.location_country,
        address: ev.location_address,
        lat: ev.location_lat != null ? Number(ev.location_lat) : null,
        lng: ev.location_lng != null ? Number(ev.location_lng) : null,
        organizerName: ev.organizer_name,
        pricesCents: offerCats.map((c) => Number(c.price_cents)),
        currency: String(cats[0]?.currency ?? "MXN"),
        soldOut,
        registrationOpensAt: iso(ev.registration_opens_at),
      }),
      breadcrumbLd([
        [lang === "es" ? "Inicio" : "Home", "/"],
        [lang === "es" ? "Eventos" : "Events", "/events"],
        [ev.title, `/events/${ev.slug}`],
      ]),
    ],
  };
}

const notFound = (pathname: string, lang: SeoLang): SeoMeta => ({
  path: pathname,
  lang,
  title: lang === "es" ? `Página no encontrada · ${SEO_SITE_NAME}` : `Page not found · ${SEO_SITE_NAME}`,
  description: lang === "es" ? "La página que buscas no existe o ya no está disponible." : "The page you are looking for does not exist or is no longer available.",
  noindex: true,
  status: 404,
});

const LEGAL_TITLES: Record<string, Record<SeoLang, string>> = {
  terms: { es: "Términos y condiciones", en: "Terms of service" },
  privacy: { es: "Aviso de privacidad", en: "Privacy notice" },
  "organizer-terms": { es: "Términos para organizadores", en: "Organizer terms" },
};

/** SEO meta for any request path (host decides vanity event subdomains). */
export async function resolveSeoMeta(
  pool: Pool,
  opts: { pathname: string; host?: string | null; lang: SeoLang },
): Promise<SeoMeta> {
  const lang = opts.lang;
  const pathname = opts.pathname.replace(/\/+$/, "") || "/";

  // {sub}.triboosport.com → the event page, canonical on the main domain.
  const sub = parseEventSubdomainFromHost(opts.host);
  if (sub && pathname === "/") {
    const ev = await loadSeoEvent(pool, { subdomain: sub });
    return ev ? eventMeta(pool, ev, lang) : notFound(pathname, lang);
  }

  if (isPrivateSeoPath(pathname)) {
    return { path: pathname, lang, title: SEO_SITE_NAME, description: STATIC_SEO_PAGES[0].copy[lang].description, noindex: true };
  }
  if (pathname === "/organizers/signup" || pathname === "/login/reset") {
    return { path: pathname, lang, title: `${lang === "es" ? "Crea tu cuenta de organizador" : "Create your organizer account"} · ${SEO_SITE_NAME}`, description: STATIC_SEO_PAGES[2].copy[lang].description, noindex: true };
  }

  const stat = STATIC_SEO_PAGES.find((p) => p.path === pathname);
  if (stat) {
    return { path: stat.path, lang, ...stat.copy[lang], alternates: true, jsonLd: stat.jsonLd?.(lang) };
  }

  let m = pathname.match(/^\/events\/([^/]+)$/);
  if (m) {
    const ev = await loadSeoEvent(pool, { slug: decodeURIComponent(m[1]) });
    if (!ev || ev.status === "draft" || ev.status === "pending_approval") return notFound(pathname, lang);
    return eventMeta(pool, ev, lang);
  }

  m = pathname.match(/^\/blog\/([^/]+)$/);
  if (m) {
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT slug, title, excerpt, cover_image_url, author_name, seo_title, seo_description, locale, published_at, updated_at
       FROM blog_posts WHERE slug = ? AND status = 'published' LIMIT 1`,
      [decodeURIComponent(m[1])],
    );
    const post = rows[0];
    if (!post) return notFound(pathname, lang);
    const postLang: SeoLang = String(post.locale).startsWith("en") ? "en" : "es";
    const title = String(post.seo_title || post.title);
    const description = String(post.seo_description || post.excerpt || post.title);
    const image = absoluteImage(post.cover_image_url);
    const url = seoUrl(`/blog/${post.slug}`);
    return {
      path: `/blog/${post.slug}`,
      lang: postLang,
      canonical: url,
      title: `${title} · ${SEO_SITE_NAME}`,
      description,
      image,
      ogType: "article",
      publishedTime: iso(post.published_at),
      modifiedTime: iso(post.updated_at),
      jsonLd: [
        {
          "@type": "BlogPosting",
          headline: truncateSeoText(title, 110),
          description: truncateSeoText(description, 300),
          url,
          mainEntityOfPage: url,
          inLanguage: HTML_LANGS[postLang],
          ...(image ? { image: [image] } : {}),
          ...(post.published_at ? { datePublished: iso(post.published_at) } : {}),
          ...(post.updated_at ? { dateModified: iso(post.updated_at) } : {}),
          author: post.author_name ? { "@type": "Person", name: post.author_name } : { "@id": `${SEO_ORIGIN}/#org` },
          publisher: ORGANIZATION_LD,
        },
        breadcrumbLd([["Inicio", "/"], ["Blog", "/blog"], [title, `/blog/${post.slug}`]]),
      ],
    };
  }

  m = pathname.match(/^\/communities\/([^/]+)$/);
  if (m) {
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT name, slug, description, avatar_url FROM athlete_teams WHERE slug = ? AND is_public = 1 LIMIT 1`,
      [decodeURIComponent(m[1])],
    );
    const team = rows[0];
    if (!team) return notFound(pathname, lang);
    return {
      path: `/communities/${team.slug}`,
      lang,
      title: `${team.name} · ${lang === "es" ? "Comunidad" : "Community"} · ${SEO_SITE_NAME}`,
      description:
        String(team.description || "").trim() ||
        (lang === "es" ? `Únete a ${team.name} en Triboo Sport.` : `Join ${team.name} on Triboo Sport.`),
      image: absoluteImage(team.avatar_url),
      alternates: true,
      jsonLd: [{ "@type": "SportsTeam", name: team.name, url: seoUrl(`/communities/${team.slug}`) }],
    };
  }

  m = pathname.match(/^\/legal\/([^/]+)$/);
  if (m && LEGAL_TITLES[m[1]]) {
    return {
      path: pathname,
      lang,
      title: `${LEGAL_TITLES[m[1]][lang]} · ${SEO_SITE_NAME}`,
      description: lang === "es" ? `${LEGAL_TITLES[m[1]].es} de Triboo Sport.` : `Triboo Sport ${LEGAL_TITLES[m[1]].en.toLowerCase()}.`,
      alternates: true,
    };
  }

  return notFound(pathname, lang);
}

// ── HTML template ────────────────────────────────────────────────────────────

let templateCache: { html: string; at: number } | null = null;

/** Built index.html (dist) — read from the bundle, else fetched from the deployment's static files. */
export async function loadIndexTemplate(origin: string): Promise<string> {
  if (templateCache && Date.now() - templateCache.at < 5 * 60_000) return templateCache.html;
  let html = "";
  for (const candidate of [path.resolve(process.cwd(), "dist/index.html"), path.resolve(process.cwd(), "dist/spa/index.html")]) {
    try {
      html = fs.readFileSync(candidate, "utf8");
      break;
    } catch {
      /* next */
    }
  }
  if (!html) {
    const r = await fetch(`${origin}/index.html`, { signal: AbortSignal.timeout(8_000) });
    if (!r.ok) throw new Error(`index.html fetch failed (${r.status})`);
    html = await r.text();
  }
  if (!html.includes("<!--seo:start-->")) throw new Error("index.html is missing the <!--seo:start--> marker");
  templateCache = { html, at: Date.now() };
  return html;
}

/** Replace the default SEO block + html lang with the page's own tags. */
export function injectSeo(template: string, meta: SeoMeta): string {
  return template
    .replace(/<html lang="[^"]*"/, `<html lang="${HTML_LANGS[meta.lang]}"`)
    .replace(/<!--seo:start-->[\s\S]*?<!--seo:end-->/, `<!--seo:start-->\n    ${renderSeoHead(meta)}\n    <!--seo:end-->`);
}

// ── sitemap / robots ─────────────────────────────────────────────────────────

const xmlEsc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export async function buildSitemapXml(pool: Pool): Promise<string> {
  const urls: string[] = [];
  const today = new Date().toISOString().slice(0, 10);
  const entry = (pathName: string, lastmod: string, changefreq: string, priority: number, bilingual = true) => {
    const loc = seoUrl(pathName);
    const alt = bilingual
      ? `\n    <xhtml:link rel="alternate" hreflang="es-MX" href="${xmlEsc(loc)}"/>\n    <xhtml:link rel="alternate" hreflang="en" href="${xmlEsc(seoUrl(pathName, "en"))}"/>\n    <xhtml:link rel="alternate" hreflang="x-default" href="${xmlEsc(loc)}"/>`
      : "";
    urls.push(
      `  <url>\n    <loc>${xmlEsc(loc)}</loc>${alt}\n    <lastmod>${lastmod}</lastmod>\n    <changefreq>${changefreq}</changefreq>\n    <priority>${priority.toFixed(1)}</priority>\n  </url>`,
    );
  };
  for (const p of STATIC_SEO_PAGES) entry(p.path, today, p.changefreq, p.priority);
  for (const id of Object.keys(LEGAL_TITLES)) entry(`/legal/${id}`, today, "yearly", 0.2);

  const [events] = await pool.query<RowDataPacket[]>(
    `SELECT slug, updated_at, start_date FROM events
     WHERE deleted_at IS NULL AND is_simulation = 0 AND visibility = 'public'
       AND status IN ('published','completed','cancelled')
     ORDER BY start_date DESC LIMIT 45000`,
  );
  for (const ev of events) {
    const upcoming = new Date(String(ev.start_date)).getTime() > Date.now();
    entry(`/events/${ev.slug}`, (iso(ev.updated_at) ?? today).slice(0, 10), upcoming ? "daily" : "monthly", upcoming ? 0.9 : 0.5);
  }
  const [posts] = await pool.query<RowDataPacket[]>(
    `SELECT slug, updated_at FROM blog_posts WHERE status = 'published' ORDER BY published_at DESC LIMIT 5000`,
  );
  for (const p of posts) entry(`/blog/${p.slug}`, (iso(p.updated_at) ?? today).slice(0, 10), "monthly", 0.6, false);
  const [teams] = await pool.query<RowDataPacket[]>(
    `SELECT slug, created_at AS updated_at FROM athlete_teams WHERE is_public = 1 ORDER BY id DESC LIMIT 5000`,
  );
  for (const t of teams) entry(`/communities/${t.slug}`, (iso(t.updated_at) ?? today).slice(0, 10), "weekly", 0.4);

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls.join("\n")}\n</urlset>\n`;
}

export function buildRobotsTxt(host?: string | null): string {
  // Vanity event hosts and previews: never index (canonical lives on the main domain).
  const isMain = !host || /^(www\.)?triboosport\.com$/i.test(host.split(":")[0]);
  if (!isMain) return "User-agent: *\nAllow: /\n";
  return [
    "User-agent: *",
    "Allow: /",
    "Disallow: /api/",
    "Allow: /api/og/",
    "Disallow: /staff",
    "Disallow: /portal",
    "Disallow: /voucher/",
    "Disallow: /events/sim/",
    // /login stays crawlable on purpose: it answers noindex, which Google can only honor if it may fetch it.
    "",
    `Sitemap: ${SEO_ORIGIN}/sitemap.xml`,
    "",
  ].join("\n");
}

// ── OG share card (1200×630) ─────────────────────────────────────────────────

type Node = { type: string; props: Record<string, unknown> & { children?: unknown } };
const h = (type: string, style: Record<string, unknown>, children?: unknown): Node => ({
  type,
  props: { style: { display: "flex", ...style }, children },
});

let fontsCache: Array<{ name: string; data: Buffer; weight: 400 | 700 | 800; style: "normal" }> | null = null;
function loadFonts() {
  if (fontsCache) return fontsCache;
  const dir = path.resolve(process.cwd(), "server/assets/fonts");
  fontsCache = ([400, 700, 800] as const).map((weight) => ({
    name: "Archivo",
    data: fs.readFileSync(path.join(dir, `archivo-latin-${weight}-normal.woff`)),
    weight,
    style: "normal" as const,
  }));
  return fontsCache;
}

export async function renderEventOgPng(ev: SeoEventRow): Promise<Buffer> {
  const [{ default: satori }, { Resvg }] = await Promise.all([import("satori"), import("@resvg/resvg-js")]);
  const date = formatEventDate(ev.start_date, "es", ev.timezone ?? undefined);
  const where = [ev.location_city, ev.location_state].filter(Boolean).join(", ");
  const title = ev.title.length > 70 ? `${ev.title.slice(0, 68)}…` : ev.title;
  const tree = h(
    "div",
    {
      width: "100%",
      height: "100%",
      flexDirection: "column",
      justifyContent: "space-between",
      padding: "64px 72px",
      background: "linear-gradient(135deg, #05070D 0%, #111827 55%, #2a0f08 100%)",
      color: "#ffffff",
      fontFamily: "Archivo",
    },
    [
      h("div", { alignItems: "center", gap: "16px" }, [
        h(
          "div",
          { background: "linear-gradient(135deg, #FF5A1F 0%, #F23C35 100%)", borderRadius: "999px", padding: "10px 24px", fontSize: 26, fontWeight: 700 },
          (ev.sport_name || "Evento deportivo").toUpperCase(),
        ),
      ]),
      h("div", { flexDirection: "column", gap: "22px" }, [
        h("div", { fontSize: title.length > 40 ? 64 : 78, fontWeight: 800, lineHeight: 1.05, letterSpacing: "-1px" }, title),
        h("div", { fontSize: 34, color: "#d1d5db", gap: "18px" }, [date, where].filter(Boolean).join("  ·  ")),
      ]),
      h("div", { justifyContent: "space-between", alignItems: "center", width: "100%" }, [
        h("div", { fontSize: 30, fontWeight: 800, color: "#FF5A1F" }, "TRIBOO SPORT"),
        h("div", { fontSize: 26, color: "#9ca3af" }, "Inscríbete en triboosport.com"),
      ]),
    ],
  );
  const svg = await satori(tree as never, { width: 1200, height: 630, fonts: loadFonts() });
  return new Resvg(svg, { fitTo: { mode: "width", value: 1200 } }).render().asPng();
}

/**
 * Meta for a page whose SEO lookup failed (DB timeout, etc.): the SPA still boots and
 * loads its own data, so a transient backend error never surfaces as a raw JSON body.
 */
export function fallbackSeoMeta(pathname: string, lang: SeoLang): SeoMeta {
  return {
    path: pathname.replace(/\/+$/, "") || "/",
    lang,
    title: SEO_SITE_NAME,
    description: STATIC_SEO_PAGES[0].copy[lang].description,
  };
}

/** Last-resort HTML when even the SPA template can't be loaded — retries itself. */
export function fallbackShellHtml(lang: SeoLang, opts: { autoRetry?: boolean } = {}): string {
  const autoRetry = opts.autoRetry ?? true;
  const es = lang === "es";
  const msg = autoRetry
    ? es ? "Estamos cargando Triboo…" : "Loading Triboo…"
    : es ? "No pudimos abrir esta página." : "We couldn't open this page.";
  const retry = es ? "Reintentar" : "Retry";
  return `<!DOCTYPE html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${SEO_SITE_NAME}</title><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;font-family:system-ui,sans-serif;background:#0b0f1a;color:#e5e7eb}a{color:#fff;background:#2563eb;padding:10px 18px;border-radius:10px;text-decoration:none}</style>${autoRetry ? `<script>(function(){try{var k="triboo:shell-retry",n=Number(sessionStorage.getItem(k)||0);if(n>=3)return;sessionStorage.setItem(k,String(n+1));setTimeout(function(){location.reload()},4000)}catch(e){}})()</script>` : ""}</head><body><div style="text-align:center"><p>${msg}</p><p><a href="">${retry}</a></p></div></body></html>`;
}
