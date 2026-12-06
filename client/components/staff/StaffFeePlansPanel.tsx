import { useEffect, useState } from "react";
import { useFormik } from "formik";
import * as Yup from "yup";
import { useTranslation } from "react-i18next";
import { Archive, BadgePercent, Copy, Loader2, Star } from "lucide-react";
import type { AdminFeePlan } from "@shared/api";
import { formatMxnFromCents } from "@shared/checkoutBreakdown";
import {
  PAYMENT_METHOD_KEYS,
  type PaymentMethodKey,
  type ProcessorKey,
  type ProcessorRates,
} from "@shared/feePlans";
import PortalErrorAlert from "@/components/athlete/PortalErrorAlert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  archiveFeePlan,
  createFeePlanVersion,
  fetchAdminFeePlans,
  setDefaultFeePlan,
} from "@/store/slices/feePlansSlice";

const PROCESSORS: ProcessorKey[] = ["stripe", "mercadopago"];

type RateField = `${ProcessorKey}_${PaymentMethodKey}_${"percent" | "fixed"}`;

type PlanFormValues = {
  code: string;
  name: string;
  tribooPercent: number;
  tribooFixedMxn: number;
  ivaPercent: number;
  makeDefault: boolean;
} & Record<RateField, number>;

const rateSchema = Yup.number().min(0).max(50).required();

const planSchema = Yup.object({
  code: Yup.string().matches(/^[a-z0-9_]{2,64}$/).required(),
  name: Yup.string().trim().max(120).required(),
  tribooPercent: Yup.number().min(0).max(50).required(),
  tribooFixedMxn: Yup.number().min(0).max(1000).required(),
  ivaPercent: Yup.number().min(0).max(50).required(),
  ...Object.fromEntries(
    PROCESSORS.flatMap((p) =>
      PAYMENT_METHOD_KEYS.flatMap((m) => [
        [`${p}_${m}_percent`, rateSchema],
        [`${p}_${m}_fixed`, Yup.number().min(0).max(1000).required()],
      ]),
    ),
  ),
});

function valuesFromPlan(plan: AdminFeePlan): PlanFormValues {
  const rates = Object.fromEntries(
    PROCESSORS.flatMap((p) =>
      PAYMENT_METHOD_KEYS.flatMap((m) => [
        [`${p}_${m}_percent`, plan.processorRates[p][m].percent],
        [`${p}_${m}_fixed`, plan.processorRates[p][m].fixedCents / 100],
      ]),
    ),
  ) as Record<RateField, number>;
  return {
    code: plan.code,
    name: plan.name,
    tribooPercent: plan.tribooPercent,
    tribooFixedMxn: plan.tribooFixedCents / 100,
    ivaPercent: Math.round(plan.ivaRate * 100),
    // Never inherit: moving the platform default must be an explicit choice.
    makeDefault: false,
    ...rates,
  };
}

function ratesFromValues(v: PlanFormValues): ProcessorRates {
  const out = {} as ProcessorRates;
  for (const p of PROCESSORS) {
    out[p] = {} as ProcessorRates[ProcessorKey];
    for (const m of PAYMENT_METHOD_KEYS) {
      out[p][m] = {
        percent: Number(v[`${p}_${m}_percent`]),
        fixedCents: Math.round(Number(v[`${p}_${m}_fixed`]) * 100),
      };
    }
  }
  return out;
}

/** Admin: immutable fee plans — "edit" creates a new version; live events keep theirs. */
export default function StaffFeePlansPanel() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const { adminPlans, adminLoading, saving, error } = useAppSelector((s) => s.feePlans);
  const [source, setSource] = useState<AdminFeePlan | null>(null);

  useEffect(() => {
    void dispatch(fetchAdminFeePlans());
  }, [dispatch]);

  const formik = useFormik<PlanFormValues>({
    enableReinitialize: true,
    initialValues: source ? valuesFromPlan(source) : ({} as PlanFormValues),
    validationSchema: planSchema,
    onSubmit: async (values) => {
      const result = await dispatch(
        createFeePlanVersion({
          code: values.code,
          name: values.name,
          tribooPercent: Number(values.tribooPercent),
          tribooFixedCents: Math.round(Number(values.tribooFixedMxn) * 100),
          ivaRate: Number(values.ivaPercent) / 100,
          processorRates: ratesFromValues(values),
          supersedesPlanId: source?.id ?? null,
          makeDefault: values.makeDefault,
        }),
      );
      if (createFeePlanVersion.fulfilled.match(result)) setSource(null);
    },
  });

  return (
    <section className="space-y-4 rounded-2xl border border-border bg-card/40 p-4 md:p-6">
      <div className="flex items-start gap-3">
        <div className="rounded-xl bg-primary/10 p-2.5">
          <BadgePercent className="h-5 w-5 text-primary" />
        </div>
        <div>
          <h2 className="text-lg font-bold">{t("staffPortal.feePlans.title")}</h2>
          <p className="text-sm text-muted-foreground">{t("staffPortal.feePlans.subtitle")}</p>
        </div>
      </div>

      {error ? <PortalErrorAlert error={error} /> : null}

      {adminLoading && adminPlans.length === 0 ? (
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      ) : (
        <ul className="space-y-2">
          {adminPlans.map((plan) => (
            <li
              key={plan.id}
              className="flex flex-col gap-3 rounded-xl border border-border bg-background/60 p-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 font-medium">
                  {plan.name}
                  <span className="text-xs text-muted-foreground">
                    {plan.code} · v{plan.version}
                  </span>
                  {plan.isDefault ? <Badge>{t("staffPortal.feePlans.default")}</Badge> : null}
                  {plan.archivedAt ? (
                    <Badge variant="secondary">{t("staffPortal.feePlans.archived")}</Badge>
                  ) : null}
                </p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {plan.tribooPercent}% + {formatMxnFromCents(plan.tribooFixedCents)} + IVA{" "}
                  {Math.round(plan.ivaRate * 100)}% ·{" "}
                  {t("staffPortal.feePlans.eventCount", { count: plan.eventCount })}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => setSource(plan)} disabled={saving}>
                  <Copy className="mr-1.5 h-3.5 w-3.5" />
                  {t("staffPortal.feePlans.newVersion")}
                </Button>
                {!plan.isDefault && !plan.archivedAt ? (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={saving}
                    onClick={() => void dispatch(setDefaultFeePlan(plan.id))}
                  >
                    <Star className="mr-1.5 h-3.5 w-3.5" />
                    {t("staffPortal.feePlans.makeDefault")}
                  </Button>
                ) : null}
                {!plan.archivedAt && !plan.isDefault ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={saving}
                    onClick={() => void dispatch(archiveFeePlan(plan.id))}
                  >
                    <Archive className="mr-1.5 h-3.5 w-3.5" />
                    {t("staffPortal.feePlans.archive")}
                  </Button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={Boolean(source)} onOpenChange={(open) => !open && setSource(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t("staffPortal.feePlans.newVersionTitle")}</DialogTitle>
          </DialogHeader>
          {source ? (
            <form onSubmit={formik.handleSubmit} className="space-y-4">
              <p className="text-xs text-muted-foreground">{t("staffPortal.feePlans.immutableNote")}</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="fp-code">{t("staffPortal.feePlans.code")}</Label>
                  <Input id="fp-code" {...formik.getFieldProps("code")} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="fp-name">{t("staffPortal.feePlans.name")}</Label>
                  <Input id="fp-name" {...formik.getFieldProps("name")} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="fp-pct">{t("staffPortal.feePlans.tribooPercent")}</Label>
                  <Input id="fp-pct" type="number" step="0.01" {...formik.getFieldProps("tribooPercent")} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="fp-fixed">{t("staffPortal.feePlans.tribooFixed")}</Label>
                  <Input id="fp-fixed" type="number" step="0.5" {...formik.getFieldProps("tribooFixedMxn")} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="fp-iva">{t("staffPortal.feePlans.iva")}</Label>
                  <Input id="fp-iva" type="number" step="1" {...formik.getFieldProps("ivaPercent")} />
                </div>
              </div>

              {PROCESSORS.map((p) => (
                <div key={p} className="space-y-2 rounded-xl border border-border p-3">
                  <p className="text-sm font-semibold">{t(`feeCalculator.processors.${p}`)}</p>
                  {PAYMENT_METHOD_KEYS.map((m) => (
                    <div key={m} className="grid grid-cols-[5rem_1fr_1fr] items-center gap-2">
                      <span className="text-xs">{t(`feeCalculator.methods.${m}`)}</span>
                      <Input
                        type="number"
                        step="0.01"
                        aria-label={`${p} ${m} %`}
                        {...formik.getFieldProps(`${p}_${m}_percent`)}
                      />
                      <Input
                        type="number"
                        step="0.5"
                        aria-label={`${p} ${m} MXN`}
                        {...formik.getFieldProps(`${p}_${m}_fixed`)}
                      />
                    </div>
                  ))}
                </div>
              ))}

              <label className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={formik.values.makeDefault}
                  onCheckedChange={(v) => void formik.setFieldValue("makeDefault", v === true)}
                />
                {t("staffPortal.feePlans.makeDefaultForNew")}
              </label>

              <DialogFooter>
                <Button type="button" variant="ghost" onClick={() => setSource(null)}>
                  {t("common.cancel")}
                </Button>
                <Button type="submit" disabled={saving || !formik.isValid}>
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : t("staffPortal.feePlans.create")}
                </Button>
              </DialogFooter>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>
    </section>
  );
}
