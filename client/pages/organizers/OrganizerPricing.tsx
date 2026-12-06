import { useEffect } from "react";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { useTranslation } from "react-i18next";
import {
  ArrowRight,
  BadgePercent,
  CreditCard,
  Landmark,
  Receipt,
  ShieldCheck,
  Store,
  Wallet,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import MetaHelmet from "@/components/MetaHelmet";
import SectionHeader from "@/components/home/SectionHeader";
import FeeCalculator from "@/components/pricing/FeeCalculator";
import { Button } from "@/components/ui/button";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { fetchDefaultFeePlan } from "@/store/slices/feePlansSlice";
import { formatMxnFromCents } from "@shared/checkoutBreakdown";
import { PAYMENT_METHOD_KEYS, type PaymentMethodKey, type ProcessorKey } from "@shared/feePlans";

const SIGNUP_WIZARD_URL = "/organizers/signup?step=owner";

const METHOD_ICONS: Record<PaymentMethodKey, LucideIcon> = {
  card: CreditCard,
  oxxo: Store,
  spei: Landmark,
};

const fadeUp = {
  hidden: { opacity: 0, y: 20 },
  visible: { opacity: 1, y: 0 },
};

export default function OrganizerPricing() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const plan = useAppSelector((s) => s.feePlans.defaultPlan);

  useEffect(() => {
    void dispatch(fetchDefaultFeePlan());
  }, [dispatch]);

  const ivaPct = Math.round(plan.ivaRate * 100);
  const highlights: Array<{ icon: LucideIcon; title: string; body: string }> = [
    {
      icon: Wallet,
      title: t("pricingPage.highlights.noMonthly.title"),
      body: t("pricingPage.highlights.noMonthly.body"),
    },
    {
      icon: Receipt,
      title: t("pricingPage.highlights.transparent.title"),
      body: t("pricingPage.highlights.transparent.body"),
    },
    {
      icon: ShieldCheck,
      title: t("pricingPage.highlights.payouts.title"),
      body: t("pricingPage.highlights.payouts.body"),
    },
  ];

  return (
    <div className="min-h-[calc(100vh-4.5rem)] bg-gradient-dark">
      <MetaHelmet
        title={t("pricingPage.metaTitle")}
        description={t("pricingPage.metaDescription")}
        path="/organizers/pricing"
      />

      {/* Hero */}
      <section className="relative overflow-hidden border-b border-border/60">
        <div className="absolute inset-0 bg-triboo-black" />
        <div className="absolute inset-0 bg-gradient-to-br from-primary/15 via-transparent to-accent/10" />
        <div className="absolute -top-20 right-0 h-72 w-72 rounded-full bg-primary/10 blur-3xl" />
        <div className="relative max-w-4xl mx-auto px-4 py-12 md:py-20 text-center animate-slide-up">
          <p className="text-xs uppercase tracking-[0.2em] text-primary font-semibold mb-4">
            {t("pricingPage.eyebrow")}
          </p>
          <h1 className="text-3xl md:text-5xl font-bold leading-tight text-white">
            {t("pricingPage.title")}
          </h1>
          <div className="mt-8 inline-flex flex-col items-center rounded-2xl border border-white/15 bg-white/5 px-6 py-5 backdrop-blur">
            <span className="flex items-center gap-2 text-white/70 text-sm">
              <BadgePercent className="h-4 w-4 text-primary" />
              {t("pricingPage.tribooFeeLabel")}
            </span>
            <span className="mt-1 text-4xl md:text-5xl font-extrabold text-white tabular-nums">
              {plan.tribooPercent}% + {formatMxnFromCents(plan.tribooFixedCents)}
            </span>
            <span className="mt-1 text-sm text-white/65">
              {t("pricingPage.tribooFeeSub", { iva: ivaPct })}
            </span>
          </div>
          <p className="text-base md:text-lg text-white/75 max-w-2xl mx-auto leading-relaxed mt-6">
            {t("pricingPage.subtitle")}
          </p>
        </div>
      </section>

      <div className="max-w-5xl mx-auto px-4 py-14 md:py-20 space-y-16 md:space-y-20">
        {/* Calculator */}
        <section id="calculator" className="space-y-6">
          <SectionHeader
            title={t("pricingPage.calculatorTitle")}
            subtitle={t("pricingPage.calculatorSubtitle")}
          />
          <FeeCalculator plan={plan} />
        </section>

        {/* Processor rates */}
        <section className="space-y-6">
          <SectionHeader
            title={t("pricingPage.ratesTitle")}
            subtitle={t("pricingPage.ratesSubtitle", { iva: ivaPct })}
          />
          <div className="grid gap-4 md:grid-cols-2">
            {(["stripe", "mercadopago"] as ProcessorKey[]).map((proc, i) => (
              <motion.div
                key={proc}
                variants={fadeUp}
                initial="hidden"
                whileInView="visible"
                viewport={{ once: true, margin: "-40px" }}
                transition={{ duration: 0.4, delay: i * 0.08 }}
                className="rounded-2xl border border-border bg-card/60 p-5 md:p-6"
              >
                <h3 className="font-semibold mb-1">{t(`feeCalculator.processors.${proc}`)}</h3>
                <p className="text-xs text-muted-foreground mb-4">{t(`pricingPage.processorNote.${proc}`)}</p>
                <ul className="space-y-2.5">
                  {PAYMENT_METHOD_KEYS.map((m) => {
                    const Icon = METHOD_ICONS[m];
                    const r = plan.processorRates[proc][m];
                    return (
                      <li key={m} className="flex items-center justify-between gap-3 text-sm">
                        <span className="flex items-center gap-2">
                          <Icon className="h-4 w-4 text-primary" />
                          {t(`feeCalculator.methods.${m}`)}
                        </span>
                        <span className="font-medium tabular-nums">
                          {r.percent > 0 ? `${r.percent}% + ` : ""}
                          {formatMxnFromCents(r.fixedCents)}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </motion.div>
            ))}
          </div>
          <p className="text-xs text-muted-foreground text-center">{t("feeCalculator.ratesDisclaimer")}</p>
        </section>

        {/* Highlights */}
        <section className="grid gap-4 md:grid-cols-3">
          {highlights.map((h, i) => (
            <motion.div
              key={h.title}
              variants={fadeUp}
              initial="hidden"
              whileInView="visible"
              viewport={{ once: true, margin: "-40px" }}
              transition={{ duration: 0.4, delay: i * 0.06 }}
              className="rounded-2xl border border-border bg-card/60 p-5"
            >
              <div className="rounded-xl bg-primary/10 p-3 w-fit mb-3">
                <h.icon className="h-5 w-5 text-primary" />
              </div>
              <h3 className="font-semibold mb-1.5">{h.title}</h3>
              <p className="text-sm text-muted-foreground leading-relaxed">{h.body}</p>
            </motion.div>
          ))}
        </section>

        {/* FAQ-lite */}
        <section className="rounded-2xl border border-border bg-card/40 p-6 md:p-8 space-y-5">
          <h2 className="text-xl md:text-2xl font-bold">{t("pricingPage.faqTitle")}</h2>
          {(["who", "iva", "free", "invoice"] as const).map((k) => (
            <div key={k}>
              <h3 className="font-semibold">{t(`pricingPage.faq.${k}.q`)}</h3>
              <p className="text-sm text-muted-foreground leading-relaxed mt-1">
                {t(`pricingPage.faq.${k}.a`)}
              </p>
            </div>
          ))}
          <Button asChild size="lg" className="h-11 w-full sm:w-auto">
            <Link to={SIGNUP_WIZARD_URL}>
              {t("organizerSignup.start.cta")}
              <ArrowRight className="ml-2 h-4 w-4" />
            </Link>
          </Button>
        </section>
      </div>
    </div>
  );
}
