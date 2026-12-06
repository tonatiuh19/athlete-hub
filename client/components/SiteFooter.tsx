import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import TribooLogo from "@/components/brand/TribooLogo";
import AppVersionLabel from "@/components/AppVersionLabel";
import PreferenceControls from "@/components/PreferenceControls";
import { FaFacebookF, FaInstagram, FaYoutube } from "react-icons/fa";

const SOCIAL_LINKS = [
  { name: "Instagram", url: "#", icon: FaInstagram },
  { name: "Facebook", url: "#", icon: FaFacebookF },
  { name: "YouTube", url: "#", icon: FaYoutube },
] as const;

export default function SiteFooter() {
  const { t } = useTranslation();

  return (
    <footer className="border-t border-border bg-card py-12 md:py-16 px-4 md:px-6 mb-24 md:mb-0">
      <div className="max-w-7xl mx-auto">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-8 md:gap-12 mb-10 md:mb-12">
          <div className="lg:col-span-1 space-y-4">
            <TribooLogo surface="auto" className="h-10 w-full max-w-[200px]" />
            <p className="text-muted-foreground text-sm leading-relaxed">
              {t("home.footer.tagline")}
            </p>
          </div>

          <div>
            <h4 className="font-semibold text-foreground mb-4 md:mb-6 text-sm uppercase tracking-wider">
              {t("home.footer.explore")}
            </h4>
            <ul className="space-y-3 text-muted-foreground text-sm">
              <li>
                <Link to="/events" className="hover:text-primary transition-colors duration-300">
                  {t("home.navEvents")}
                </Link>
              </li>
              <li>
                <Link to="/communities" className="hover:text-primary transition-colors duration-300">
                  {t("home.navCommunities")}
                </Link>
              </li>
              <li>
                <Link to="/#leaderboards" className="hover:text-primary transition-colors duration-300">
                  {t("home.navLeaderboards")}
                </Link>
              </li>
              <li>
                <Link to="/organizers/start" className="hover:text-primary transition-colors duration-300">
                  {t("home.hostEvent")}
                </Link>
              </li>
              <li>
                <Link to="/organizers/pricing" className="hover:text-primary transition-colors duration-300">
                  {t("pricingPage.footerLink")}
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h4 className="font-semibold text-foreground mb-4 md:mb-6 text-sm uppercase tracking-wider">
              {t("home.footer.company")}
            </h4>
            <ul className="space-y-3 text-muted-foreground text-sm">
              <li>
                <Link to="/about" className="hover:text-primary transition-colors duration-300">
                  {t("home.footer.about")}
                </Link>
              </li>
              <li>
                <Link to="/blog" className="hover:text-primary transition-colors duration-300">
                  {t("home.footer.blog")}
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h4 className="font-semibold text-foreground mb-4 md:mb-6 text-sm uppercase tracking-wider">
              {t("home.footer.support")}
            </h4>
            <ul className="space-y-3 text-muted-foreground text-sm">
              <li>
                <Link to="/help" className="hover:text-primary transition-colors duration-300">
                  {t("home.footer.help")}
                </Link>
              </li>
              <li>
                <Link to="/contact" className="hover:text-primary transition-colors duration-300">
                  {t("home.footer.contact")}
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h4 className="font-semibold text-foreground mb-4 md:mb-6 text-sm uppercase tracking-wider">
              {t("home.footer.legal")}
            </h4>
            <ul className="space-y-3 text-muted-foreground text-sm">
              <li>
                <Link to="/legal/privacy" className="hover:text-primary transition-colors duration-300">
                  {t("home.footer.privacy")}
                </Link>
              </li>
              <li>
                <Link to="/legal/terms" className="hover:text-primary transition-colors duration-300">
                  {t("home.footer.terms")}
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h4 className="font-semibold text-foreground mb-4 text-sm uppercase tracking-wider">
              {t("home.footer.newsletter")}
            </h4>
            <p className="text-muted-foreground text-sm mb-3">{t("home.footer.newsletterHint")}</p>
            <div className="flex rounded-lg border border-border overflow-hidden bg-card">
              <input
                type="email"
                placeholder={t("home.footer.emailPlaceholder")}
                className="flex-1 bg-transparent px-3 py-2.5 text-sm text-foreground placeholder:text-muted-foreground outline-none min-w-0"
              />
              <button
                type="button"
                className="px-4 bg-triboo-gradient text-primary-foreground font-bold text-sm hover:brightness-110 transition-all"
              >
                →
              </button>
            </div>
          </div>
        </div>

        <div className="space-y-6 border-t border-border pt-6 md:pt-8">
          {/* Row 1: preferences capsule + socials */}
          <div className="flex flex-col items-center gap-4 md:flex-row md:justify-between">
            <PreferenceControls variant="footer" />
            <div className="flex items-center gap-2">
              {SOCIAL_LINKS.map(({ name, url, icon: Icon }) => (
                <a
                  key={name}
                  href={url}
                  aria-label={name}
                  title={name}
                  className="flex h-10 w-10 items-center justify-center rounded-full border border-border bg-background/60 text-muted-foreground transition-all duration-300 hover:-translate-y-0.5 hover:border-primary/50 hover:text-primary hover:shadow-glow-triboo"
                >
                  <Icon className="h-4 w-4" />
                </a>
              ))}
            </div>
          </div>

          {/* Row 2: legal */}
          <div className="flex flex-col-reverse items-center gap-3 text-xs text-muted-foreground md:flex-row md:justify-between">
            <p className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-center md:text-left">
              <span>
                &copy; {new Date().getFullYear()} Triboo Sport. {t("home.rightsReserved")}
              </span>
              <AppVersionLabel className="rounded-full border border-border px-2 py-0.5 text-[10px] text-muted-foreground/70" />
            </p>
            <nav className="flex items-center gap-1">
              <Link to="/help" className="rounded-full px-3 py-1.5 transition-colors hover:bg-muted hover:text-foreground">
                {t("home.footer.help")}
              </Link>
              <span className="text-border" aria-hidden>
                •
              </span>
              <Link
                to="/staff/login"
                className="rounded-full px-3 py-1.5 transition-colors hover:bg-muted hover:text-foreground"
              >
                {t("home.staffAccess")}
              </Link>
            </nav>
          </div>
        </div>
      </div>
    </footer>
  );
}
