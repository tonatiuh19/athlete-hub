import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowRight, Flag, Footprints } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * "Conoce Triboo" — surfaces the About story on the home page so athletes learn they can
 * also organize events, and organizers see that athletes discover races here.
 */
export default function HomeAboutBand() {
  const { t } = useTranslation();

  const audiences = [
    {
      id: "athletes",
      icon: Footprints,
      title: t("about.audiences.athletesTitle"),
      body: t("about.audiences.athletesBody"),
      cta: t("about.audiences.athletesCta"),
      to: "/events",
    },
    {
      id: "organizers",
      icon: Flag,
      title: t("about.audiences.organizersTitle"),
      body: t("about.audiences.organizersBody"),
      cta: t("about.audiences.organizersCta"),
      to: "/organizers/start",
    },
  ];

  return (
    <section
      id="about-triboo"
      className="px-4 md:px-6 pb-14 md:pb-20 scroll-mt-[4.5rem]"
      aria-labelledby="home-about-title"
    >
      <div className="relative mx-auto w-full max-w-7xl overflow-hidden rounded-3xl border border-border bg-gradient-to-br from-card via-card/80 to-background p-6 md:p-10">
        <div
          aria-hidden
          className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-primary/15 blur-3xl"
        />
        <div className="relative grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] lg:items-center">
          <div className="space-y-4">
            <p className="text-xs font-semibold uppercase tracking-widest text-primary">
              {t("home.about.eyebrow")}
            </p>
            <h2
              id="home-about-title"
              className="text-2xl font-bold leading-tight tracking-tight text-foreground md:text-4xl"
            >
              {t("about.hero.title")}{" "}
              <span className="text-primary">{t("about.hero.titleHighlight")}</span>
            </h2>
            <p className="max-w-lg text-sm leading-relaxed text-muted-foreground md:text-base">
              {t("about.audiences.subtitle")}
            </p>
            <Button asChild variant="outline" className="rounded-xl">
              <Link to="/about">
                {t("home.about.storyCta")}
                <ArrowRight className="ml-1.5 h-4 w-4" />
              </Link>
            </Button>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            {audiences.map(({ id, icon: Icon, title, body, cta, to }) => (
              <Link
                key={id}
                to={to}
                className="group flex flex-col rounded-2xl border border-border bg-background/60 p-5 transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-glow-triboo"
              >
                <span className="mb-4 inline-flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <Icon className="h-5 w-5" />
                </span>
                <h3 className="font-bold text-foreground">{title}</h3>
                <p className="mt-2 flex-1 text-sm leading-relaxed text-muted-foreground">{body}</p>
                <span className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-primary">
                  {cta}
                  <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                </span>
              </Link>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
