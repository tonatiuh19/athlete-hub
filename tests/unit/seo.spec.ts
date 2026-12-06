import { describe, expect, it } from "vitest";
import {
  buildSportsEventLd,
  eventSeoTitle,
  isPrivateSeoPath,
  jsonLdScript,
  plainTextFromHtml,
  renderSeoHead,
  seoLangFromQuery,
  seoUrl,
  truncateSeoText,
} from "@shared/seo";
import { buildRobotsTxt, buildSitemapXml, injectSeo, resolveSeoMeta } from "../../server/seoPages";

/** Minimal pool: answers by table name. */
function fakePool(data: { events?: any[]; categories?: any[]; posts?: any[]; teams?: any[] }) {
  return {
    query: async (sql: string, params: unknown[] = []) => {
      const q = sql.toLowerCase();
      if (q.includes("from event_categories")) return [data.categories ?? []];
      if (q.includes("from events e")) {
        const key = params[0];
        return [(data.events ?? []).filter((e) => e.slug === key || e.subdomain === key)];
      }
      if (q.includes("from events")) return [data.events ?? []];
      if (q.includes("from blog_posts")) {
        return [q.includes("where slug") ? (data.posts ?? []).filter((p) => p.slug === params[0]) : data.posts ?? []];
      }
      if (q.includes("from athlete_teams")) {
        return [q.includes("where slug") ? (data.teams ?? []).filter((t) => t.slug === params[0]) : data.teams ?? []];
      }
      throw new Error(`unexpected SQL ${sql}`);
    },
  } as any;
}

const EVENT = {
  slug: "maraton-cdmx",
  subdomain: "maratoncdmx",
  title: "Maratón CDMX",
  short_description: null,
  description: "<p>La carrera <b>más</b> grande &amp; bonita</p>",
  hero_image_url: null,
  banner_image_url: null,
  start_date: "2027-08-29T13:00:00.000Z",
  end_date: null,
  registration_opens_at: null,
  status: "published",
  visibility: "public",
  timezone: "America/Mexico_City",
  location_name: "Zócalo",
  location_address: null,
  location_city: "Ciudad de México",
  location_state: "CDMX",
  location_country: "MX",
  location_lat: "19.43",
  location_lng: "-99.13",
  updated_at: "2026-12-01T00:00:00.000Z",
  sport_name: "Running",
  organizer_name: "Org",
};

describe("shared/seo", () => {
  it("languages: es is the bare canonical, en adds ?lang=en", () => {
    expect(seoUrl("/events/x")).toBe("https://www.triboosport.com/events/x");
    expect(seoUrl("/events/x", "en")).toBe("https://www.triboosport.com/events/x?lang=en");
    expect(seoUrl("/")).toBe("https://www.triboosport.com/");
    expect(seoLangFromQuery("en-US")).toBe("en");
    expect(seoLangFromQuery(undefined)).toBe("es");
  });

  it("escapes attribute / title injection and script breakouts", () => {
    const head = renderSeoHead({
      path: "/x",
      lang: "es",
      title: 'Bad "title" <script>',
      description: "a & b",
      jsonLd: [{ "@type": "Thing", name: "</script><script>alert(1)</script>" }],
    });
    expect(head).toContain("Bad &quot;title&quot; &lt;script&gt;");
    expect(head).not.toContain("</script><script>");
    expect(jsonLdScript([{ n: "</script>" }])).not.toContain("</");
  });

  it("noindex pages emit no canonical / hreflang", () => {
    const head = renderSeoHead({ path: "/staff", lang: "es", title: "x", description: "y", noindex: true, alternates: true });
    expect(head).toContain('content="noindex, nofollow"');
    expect(head).not.toContain('rel="canonical"');
    expect(head).not.toContain("hreflang");
  });

  it("text helpers", () => {
    expect(plainTextFromHtml(EVENT.description)).toBe("La carrera más grande & bonita");
    expect(truncateSeoText("a ".repeat(200), 20).length).toBeLessThanOrEqual(20);
    expect(eventSeoTitle("Maratón", "León", "es")).toBe("Maratón en León · Inscripciones");
    expect(isPrivateSeoPath("/portal/registrations")).toBe(true);
    expect(isPrivateSeoPath("/events/sim/abc")).toBe(true);
    expect(isPrivateSeoPath("/events/foo")).toBe(false);
  });

  it("SportsEvent: aggregate offer, cancelled status, geo", () => {
    const ld = buildSportsEventLd({
      slug: "x",
      title: "X",
      description: "d",
      startDate: "2027-01-01",
      status: "cancelled",
      pricesCents: [12000, 35000],
      lat: 19,
      lng: -99,
    }) as any;
    expect(ld.eventStatus).toBe("https://schema.org/EventCancelled");
    expect(ld.offers).toMatchObject({ "@type": "AggregateOffer", lowPrice: "120.00", highPrice: "350.00", priceCurrency: "MXN" });
    expect(ld.location.geo).toEqual({ "@type": "GeoCoordinates", latitude: 19, longitude: -99 });
  });
});

describe("server/seoPages", () => {
  it("public event: indexed, generated OG card, Spanish copy, JSON-LD", async () => {
    const meta = await resolveSeoMeta(fakePool({ events: [EVENT], categories: [{ price_cents: 50000, capacity: 10, sold_count: 2, currency: "MXN" }] }), {
      pathname: "/events/maraton-cdmx",
      lang: "es",
    });
    expect(meta.noindex).toBe(false);
    expect(meta.title).toBe("Maratón CDMX en Ciudad de México · Inscripciones · Triboo Sport");
    expect(meta.image).toBe("https://www.triboosport.com/api/og/events/maraton-cdmx.png");
    expect(meta.description).toContain("La carrera más grande");
    expect((meta.jsonLd?.[0] as any).offers.price).toBe("500.00");
  });

  it("unlisted event: share preview but noindex; draft: 404", async () => {
    const unlisted = await resolveSeoMeta(fakePool({ events: [{ ...EVENT, visibility: "unlisted" }] }), { pathname: "/events/maraton-cdmx", lang: "es" });
    expect(unlisted.noindex).toBe(true);
    expect(unlisted.title).toContain("Maratón CDMX");
    const draft = await resolveSeoMeta(fakePool({ events: [{ ...EVENT, status: "draft" }] }), { pathname: "/events/maraton-cdmx", lang: "es" });
    expect(draft.status).toBe(404);
  });

  it("vanity subdomain resolves the event, canonical on the main domain", async () => {
    const meta = await resolveSeoMeta(fakePool({ events: [EVENT] }), { pathname: "/", host: "maratoncdmx.triboosport.com", lang: "es" });
    expect(meta.path).toBe("/events/maraton-cdmx");
    expect(renderSeoHead(meta)).toContain('rel="canonical" href="https://www.triboosport.com/events/maraton-cdmx"');
  });

  it("unknown paths are real 404s, private paths noindex", async () => {
    expect((await resolveSeoMeta(fakePool({}), { pathname: "/nope", lang: "es" })).status).toBe(404);
    const priv = await resolveSeoMeta(fakePool({}), { pathname: "/portal/profile", lang: "es" });
    expect(priv.noindex).toBe(true);
    expect(priv.status ?? 200).toBe(200);
  });

  it("injects into the template and sets html lang", () => {
    const tpl = '<html lang="es-MX"><head><!--seo:start--><title>old</title><!--seo:end--></head></html>';
    const out = injectSeo(tpl, { path: "/", lang: "en", title: "New", description: "d" });
    expect(out).toContain('<html lang="en"');
    expect(out).toContain("New</title>");
    expect(out).not.toContain("<title>old</title>");
  });

  it("sitemap lists static pages, public events and posts with hreflang", async () => {
    const xml = await buildSitemapXml(fakePool({ events: [EVENT], posts: [{ slug: "tips", updated_at: "2026-11-01" }], teams: [] }));
    expect(xml).toContain("<loc>https://www.triboosport.com/events/maraton-cdmx</loc>");
    expect(xml).toContain("<loc>https://www.triboosport.com/blog/tips</loc>");
    expect(xml).toContain('hreflang="en" href="https://www.triboosport.com/events?lang=en"');
  });

  it("robots: main domain blocks private areas and points to the sitemap", () => {
    const main = buildRobotsTxt("www.triboosport.com");
    expect(main).toContain("Disallow: /staff");
    expect(main).toContain("Sitemap: https://www.triboosport.com/sitemap.xml");
    expect(buildRobotsTxt("carrera.triboosport.com")).not.toContain("Sitemap");
  });
});
