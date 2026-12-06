import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import { useTranslation } from "react-i18next";
import { Banknote, CreditCard, Landmark, Store, Users } from "lucide-react";
import { formatMxnFromCents, type FeePresentation } from "@shared/checkoutBreakdown";
import {
  PAYMENT_METHOD_KEYS,
  compareAllMethods,
  computeV2FeeParts,
  type FeePlan,
  type PaymentMethodKey,
  type ProcessorKey,
} from "@shared/feePlans";
import SegmentedChoice from "@/components/ui/segmented-choice";
import QuantityStepper from "@/components/ui/quantity-stepper";
import { Slider } from "@/components/ui/slider";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

const METHOD_ICONS: Record<PaymentMethodKey, typeof CreditCard> = {
  card: CreditCard,
  oxxo: Store,
  spei: Landmark,
};

interface FeeCalculatorProps {
  plan: FeePlan;
  defaultPriceMxn?: number;
  defaultPresentation?: FeePresentation;
  /** Lock the processor (event editor knows the organizer's rail). */
  processor?: ProcessorKey;
  /** Only show these methods (event editor toggles). */
  enabledMethods?: PaymentMethodKey[];
  /** Hide the all-methods comparison table. */
  compact?: boolean;
  className?: string;
}

/**
 * Interactive v2 commission calculator: Triboo fee + IVA, processor fee + IVA,
 * organizer net and athlete total — per processor and payment method.
 */
export default function FeeCalculator({
  plan,
  defaultPriceMxn = 500,
  defaultPresentation = "pass_through",
  processor: lockedProcessor,
  enabledMethods,
  compact = false,
  className,
}: FeeCalculatorProps) {
  const { t } = useTranslation();
  const methods = enabledMethods?.length ? enabledMethods : [...PAYMENT_METHOD_KEYS];
  const [priceMxn, setPriceMxn] = useState(defaultPriceMxn);
  const [participants, setParticipants] = useState(1);
  const [presentation, setPresentation] = useState<FeePresentation>(defaultPresentation);
  const [processor, setProcessor] = useState<ProcessorKey>(lockedProcessor ?? "stripe");
  const [method, setMethod] = useState<PaymentMethodKey>(methods[0] ?? "card");

  const activeProcessor = lockedProcessor ?? processor;
  const activeMethod = methods.includes(method) ? method : methods[0];
  const listPriceCents = Math.max(0, Math.round(priceMxn * 100)) * participants;

  const parts = useMemo(
    () =>
      computeV2FeeParts({
        listPriceCents,
        feePresentation: presentation,
        ctx: { plan, processor: activeProcessor, method: activeMethod, participants },
      }),
    [listPriceCents, presentation, plan, activeProcessor, activeMethod, participants],
  );

  const comparison = useMemo(
    () =>
      compareAllMethods({ plan, listPriceCents, participants, feePresentation: presentation }).filter(
        (row) =>
          methods.includes(row.method) && (!lockedProcessor || row.processor === lockedProcessor),
      ),
    [plan, listPriceCents, participants, presentation, methods, lockedProcessor],
  );

  const total = Math.max(1, parts.athleteTotalCents);
  const negativeNet = parts.organizerReceivesCents < 0;
  const segments = [
    { key: "organizer", cents: parts.organizerReceivesCents, className: "bg-success" },
    { key: "triboo", cents: parts.tribooFeeCents, className: "bg-primary" },
    { key: "tribooIva", cents: parts.tribooFeeIvaCents, className: "bg-primary/40" },
    { key: "processor", cents: parts.processorFeeCents, className: "bg-foreground/60" },
    { key: "processorIva", cents: parts.processorFeeIvaCents, className: "bg-foreground/25" },
  ] as const;

  const rate = plan.processorRates[activeProcessor][activeMethod];
  const processorName = t(`feeCalculator.processors.${activeProcessor}`);

  return (
    <div className={cn("min-w-0 rounded-2xl border border-border bg-card/70 p-4 md:p-6 space-y-6", className)}>
      {/* Inputs */}
      <div className="grid gap-5 md:grid-cols-2">
        <div className="space-y-3">
          <Label htmlFor="fee-calc-price">{t("feeCalculator.ticketPrice")}</Label>
          <div className="flex items-center gap-3">
            <span className="text-sm text-muted-foreground">$</span>
            <Input
              id="fee-calc-price"
              type="number"
              inputMode="decimal"
              min={0}
              step={10}
              value={priceMxn}
              onChange={(e) => setPriceMxn(Math.max(0, Number(e.target.value) || 0))}
              className="h-11 text-lg font-semibold"
            />
            <span className="shrink-0 text-sm text-muted-foreground">MXN</span>
          </div>
          <Slider
            value={[Math.min(priceMxn, 5000)]}
            min={0}
            max={5000}
            step={50}
            onValueChange={([v]) => setPriceMxn(v)}
            aria-label={t("feeCalculator.ticketPrice")}
          />
        </div>

        <div className="space-y-3">
          <Label className="flex items-center gap-2">
            <Users className="h-4 w-4 text-muted-foreground" />
            {t("feeCalculator.participants")}
          </Label>
          <QuantityStepper
            value={participants}
            min={1}
            max={20}
            onChange={setParticipants}
            decreaseLabel={t("feeCalculator.fewerParticipants")}
            increaseLabel={t("feeCalculator.moreParticipants")}
          />
          <SegmentedChoice<FeePresentation>
            aria-label={t("feeCalculator.whoPays")}
            value={presentation}
            onChange={setPresentation}
            options={[
              { value: "pass_through", label: t("feeCalculator.athletePays") },
              { value: "absorb_all", label: t("feeCalculator.organizerAbsorbs") },
            ]}
          />
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        {!lockedProcessor && (
          <SegmentedChoice<ProcessorKey>
            aria-label={t("feeCalculator.processor")}
            value={processor}
            onChange={setProcessor}
            options={[
              { value: "stripe", label: t("feeCalculator.processors.stripe") },
              { value: "mercadopago", label: t("feeCalculator.processors.mercadopago") },
            ]}
          />
        )}
        {methods.length > 1 && (
          <SegmentedChoice<PaymentMethodKey>
            aria-label={t("feeCalculator.method")}
            value={activeMethod}
            onChange={setMethod}
            className={lockedProcessor ? "md:col-span-2" : undefined}
            options={methods.map((m) => {
              const Icon = METHOD_ICONS[m];
              return {
                value: m,
                label: t(`feeCalculator.methods.${m}`),
                icon: <Icon className="h-4 w-4" />,
              };
            })}
          />
        )}
      </div>

      {/* Headline numbers */}
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-xl border border-border bg-background/60 p-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">
            {t("feeCalculator.athleteTotal")}
          </p>
          <motion.p
            key={parts.athleteTotalCents}
            initial={{ opacity: 0.4, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            className="text-2xl md:text-3xl font-bold tabular-nums"
          >
            {formatMxnFromCents(parts.athleteTotalCents)}
          </motion.p>
        </div>
        <div
          className={cn(
            "rounded-xl border p-4",
            negativeNet ? "border-destructive/50 bg-destructive/10" : "border-success/40 bg-success/10",
          )}
        >
          <p className={cn("text-xs uppercase tracking-wide", negativeNet ? "text-destructive" : "text-success")}>{t("feeCalculator.youReceive")}</p>
          <motion.p
            key={parts.organizerReceivesCents}
            initial={{ opacity: 0.4, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            className={cn("text-2xl md:text-3xl font-bold tabular-nums", negativeNet ? "text-destructive" : "text-success")}
          >
            {formatMxnFromCents(parts.organizerReceivesCents)}
          </motion.p>
        </div>
      </div>

      {/* Stacked bar */}
      <div className="space-y-3">
        <div className="flex h-4 w-full overflow-hidden rounded-full bg-muted">
          {segments.map((seg) => (
            <motion.div
              key={seg.key}
              className={seg.className}
              initial={false}
              animate={{ width: `${(Math.max(0, seg.cents) / total) * 100}%` }}
              transition={{ type: "spring", stiffness: 140, damping: 22 }}
              title={t(`feeCalculator.lines.${seg.key}`)}
            />
          ))}
        </div>

        <ul className="divide-y divide-border rounded-xl border border-border text-sm">
          {segments.map((seg) => (
            <li key={seg.key} className="flex items-center justify-between gap-3 px-3 py-2.5">
              <span className="flex items-center gap-2 min-w-0">
                <span className={cn("h-2.5 w-2.5 shrink-0 rounded-full", seg.className)} />
                <span className="truncate">
                  {t(`feeCalculator.lines.${seg.key}`, {
                    processor: processorName,
                    percent: plan.tribooPercent,
                    fixed: formatMxnFromCents(plan.tribooFixedCents),
                    procPercent: rate.percent,
                    procFixed: formatMxnFromCents(rate.fixedCents),
                    iva: Math.round(plan.ivaRate * 100),
                  })}
                </span>
              </span>
              <span className="shrink-0 whitespace-nowrap font-medium tabular-nums">{formatMxnFromCents(seg.cents)}</span>
            </li>
          ))}
        </ul>
        {negativeNet ? (
          <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            {t("feeCalculator.negativeNetWarning")}
          </p>
        ) : null}
        <p className="text-xs text-muted-foreground leading-relaxed">
          {presentation === "pass_through"
            ? t("feeCalculator.passThroughNote")
            : t("feeCalculator.absorbNote")}
        </p>
      </div>

      {/* Comparison */}
      {!compact && (
        <div className="space-y-2">
          <h4 className="text-sm font-semibold flex items-center gap-2">
            <Banknote className="h-4 w-4 text-primary" />
            {t("feeCalculator.compareTitle")}
          </h4>
          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 text-left font-medium">{t("feeCalculator.method")}</th>
                  <th className="px-3 py-2 text-right font-medium">{t("feeCalculator.athleteTotal")}</th>
                  <th className="px-3 py-2 text-right font-medium">{t("feeCalculator.youReceive")}</th>
                </tr>
              </thead>
              <tbody>
                {comparison.map((row) => {
                  const active = row.processor === activeProcessor && row.method === activeMethod;
                  return (
                    <tr
                      key={`${row.processor}-${row.method}`}
                      onClick={() => {
                        if (!lockedProcessor) setProcessor(row.processor);
                        setMethod(row.method);
                      }}
                      className={cn(
                        "cursor-pointer border-t border-border transition-colors hover:bg-muted/40",
                        active && "bg-primary/10",
                      )}
                    >
                      <td className="px-3 py-2">
                        {t(`feeCalculator.processors.${row.processor}`)} ·{" "}
                        {t(`feeCalculator.methods.${row.method}`)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                        {formatMxnFromCents(row.parts.athleteTotalCents)}
                      </td>
                      <td className={cn("whitespace-nowrap px-3 py-2 text-right tabular-nums", row.parts.organizerReceivesCents < 0 ? "text-destructive" : "text-success")}>
                        {formatMxnFromCents(row.parts.organizerReceivesCents)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-muted-foreground">{t("feeCalculator.ratesDisclaimer")}</p>
        </div>
      )}
    </div>
  );
}
