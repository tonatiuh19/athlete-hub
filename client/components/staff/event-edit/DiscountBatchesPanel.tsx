import { useState } from "react";
import { useFormik } from "formik";
import { CalendarClock, Download, Layers, Loader2, Plus, Power, Trash2 } from "lucide-react";
import type { StaffDiscountBatchInput, StaffDiscountBatchRow } from "@shared/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import DateTimePickerField from "@/components/ui/datetime-picker-field";
import { AffixInput } from "@/components/ui/affix-input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { FieldRow } from "@/components/staff/event-edit/primitives";
import CouponWindowBadge from "@/components/staff/event-edit/CouponWindowBadge";
import { discountBatchSchema } from "@/utils/eventEditDraftSchemas";
import { utcToEventLocalInput } from "@/utils/couponWindow";
import { formatMoneyCents } from "@/utils/eventFormat";
import { cn } from "@/lib/utils";

type T = (key: string, opts?: Record<string, unknown>) => string;

type BatchForm = {
  name: string;
  prefix: string;
  quantity: number | "";
  uses_per_code: number | "";
  discount_type: "percent" | "fixed_cents";
  discount_value: number | "";
  valid_from_local: string;
  valid_until_local: string;
};

const EMPTY: BatchForm = {
  name: "",
  prefix: "",
  quantity: 50,
  uses_per_code: 1,
  discount_type: "percent",
  discount_value: 10,
  valid_from_local: "",
  valid_until_local: "",
};

export interface DiscountBatchesPanelProps {
  batches: StaffDiscountBatchRow[];
  saving: boolean;
  error: string | null;
  timeZone: string;
  locale: string;
  numLocale: string;
  t: T;
  onCreate: (body: StaffDiscountBatchInput) => Promise<boolean>;
  onToggleActive: (batch: StaffDiscountBatchRow) => void;
  onUpdateDates: (batch: StaffDiscountBatchRow, from: string | null, until: string | null) => Promise<boolean>;
  onDelete: (batch: StaffDiscountBatchRow) => void;
  onDownload: (batch: StaffDiscountBatchRow) => void;
}

/** Coupon batches: generate N unique codes, track redemptions, export CSV. */
export default function DiscountBatchesPanel({
  batches,
  saving,
  error,
  timeZone,
  locale,
  numLocale,
  t,
  onCreate,
  onToggleActive,
  onUpdateDates,
  onDelete,
  onDownload,
}: DiscountBatchesPanelProps) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<StaffDiscountBatchRow | null>(null);
  const [editFrom, setEditFrom] = useState("");
  const [editUntil, setEditUntil] = useState("");

  const formik = useFormik<BatchForm>({
    initialValues: EMPTY,
    validationSchema: discountBatchSchema,
    onSubmit: async (v, helpers) => {
      const ok = await onCreate({
        name: v.name.trim(),
        prefix: v.prefix.trim().toUpperCase() || null,
        quantity: Number(v.quantity),
        uses_per_code: v.uses_per_code === "" ? null : Number(v.uses_per_code),
        discount_type: v.discount_type,
        discount_value:
          v.discount_type === "fixed_cents" ? Math.round(Number(v.discount_value) * 100) : Number(v.discount_value),
        valid_from_local: v.valid_from_local || null,
        valid_until_local: v.valid_until_local || null,
      });
      if (ok) {
        helpers.resetForm({ values: EMPTY });
        setOpen(false);
      }
    },
  });
  const err = (k: keyof BatchForm) =>
    formik.submitCount > 0 && typeof formik.errors[k] === "string" ? t(formik.errors[k] as string) : null;

  const valueLabel = (b: StaffDiscountBatchRow) =>
    b.discount_type === "percent" ? `${b.discount_value}%` : `$${formatMoneyCents(b.discount_value, numLocale)} MXN`;

  return (
    <div className="space-y-3 rounded-xl border border-border bg-muted/10 p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-sm font-semibold">
            <Layers className="h-4 w-4 text-primary" />
            {t("staffPortal.eventEdit.batchesTitle")}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">{t("staffPortal.eventEdit.batchesHint")}</p>
        </div>
        <Button type="button" size="sm" className="gap-1.5" onClick={() => setOpen(true)}>
          <Plus className="h-3.5 w-3.5" />
          {t("staffPortal.eventEdit.batchGenerate")}
        </Button>
      </div>

      {error ? <p className="text-xs text-destructive">{t(error)}</p> : null}

      {batches.length === 0 ? (
        <p className="text-xs text-muted-foreground">{t("staffPortal.eventEdit.batchesEmpty")}</p>
      ) : (
        <ul className="space-y-2">
          {batches.map((b) => {
            const active = Boolean(Number(b.is_active));
            const pct = b.quantity > 0 ? Math.round((Number(b.codes_used) / b.quantity) * 100) : 0;
            return (
              <li
                key={b.id}
                className={cn(
                  "space-y-2 rounded-lg border border-border bg-background/60 p-3 transition-opacity",
                  !active && "opacity-60",
                )}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <p className="truncate text-sm font-semibold">{b.name}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {t("staffPortal.eventEdit.batchSummary", {
                        count: b.quantity,
                        value: valueLabel(b),
                        uses: b.uses_per_code ?? "∞",
                      })}
                      {b.prefix ? ` · ${b.prefix}-…` : ""}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {!active ? (
                        <span className="rounded-full border border-border bg-muted/40 px-2 py-0.5 text-[10px] text-muted-foreground">
                          {t("staffPortal.eventEdit.batchInactive")}
                        </span>
                      ) : null}
                      <CouponWindowBadge validFrom={b.valid_from} validUntil={b.valid_until} timeZone={timeZone} locale={locale} t={t} />
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <Button type="button" size="sm" variant="outline" className="h-8 gap-1" onClick={() => onDownload(b)}>
                      <Download className="h-3.5 w-3.5" />
                      CSV
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8 w-8 p-0"
                      aria-label={t("staffPortal.eventEdit.batchEditDates")}
                      onClick={() => {
                        setEditing(b);
                        setEditFrom(utcToEventLocalInput(b.valid_from, timeZone));
                        setEditUntil(utcToEventLocalInput(b.valid_until, timeZone));
                      }}
                    >
                      <CalendarClock className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8 w-8 p-0"
                      aria-label={active ? t("staffPortal.eventEdit.deactivateDiscount") : t("staffPortal.eventEdit.activateDiscount")}
                      disabled={saving}
                      onClick={() => onToggleActive(b)}
                    >
                      <Power className={cn("h-3.5 w-3.5", active ? "text-success" : "text-muted-foreground")} />
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-8 w-8 p-0 text-destructive hover:bg-destructive/10 hover:text-destructive"
                      aria-label={t("staffPortal.eventEdit.batchDelete")}
                      disabled={saving || Number(b.redemptions) > 0}
                      title={Number(b.redemptions) > 0 ? t("staffPortal.errors.discountBatchInUse") : undefined}
                      onClick={() => onDelete(b)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
                <div className="space-y-1">
                  <Progress value={pct} className="h-1.5" />
                  <p className="text-[11px] text-muted-foreground tabular-nums">
                    {t("staffPortal.eventEdit.batchUsage", {
                      used: b.codes_used,
                      total: b.quantity,
                      redemptions: b.redemptions,
                    })}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* Generate batch */}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t("staffPortal.eventEdit.batchGenerate")}</DialogTitle>
            <DialogDescription>{t("staffPortal.eventEdit.batchDialogHint")}</DialogDescription>
          </DialogHeader>
          <form onSubmit={formik.handleSubmit} className="grid grid-cols-2 gap-3 [&>*]:min-w-0">
            <div className="col-span-2">
              <FieldRow fullWidth label={t("staffPortal.eventEdit.batchName")}>
                <Input placeholder={t("staffPortal.eventEdit.batchNamePlaceholder")} {...formik.getFieldProps("name")} />
                {err("name") ? <p className="text-[11px] text-destructive">{err("name")}</p> : null}
              </FieldRow>
            </div>
            <FieldRow label={t("staffPortal.eventEdit.batchQuantity")}>
              <Input type="number" inputMode="numeric" min={1} max={5000} {...formik.getFieldProps("quantity")} />
              {err("quantity") ? <p className="text-[11px] text-destructive">{err("quantity")}</p> : null}
            </FieldRow>
            <FieldRow label={t("staffPortal.eventEdit.batchPrefix")}>
              <Input
                placeholder="CORREDOR"
                maxLength={16}
                value={formik.values.prefix}
                onChange={(e) => void formik.setFieldValue("prefix", e.target.value.toUpperCase())}
              />
              {err("prefix") ? <p className="text-[11px] text-destructive">{err("prefix")}</p> : null}
            </FieldRow>
            <FieldRow label={t("staffPortal.eventEdit.discountType")}>
              <Select
                value={formik.values.discount_type}
                onValueChange={(v) => void formik.setFieldValue("discount_type", v)}
              >
                <SelectTrigger className="h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="percent">{t("staffPortal.eventEdit.discountPercent")}</SelectItem>
                  <SelectItem value="fixed_cents">{t("staffPortal.eventEdit.discountFixed")}</SelectItem>
                </SelectContent>
              </Select>
            </FieldRow>
            <FieldRow label={t("staffPortal.eventEdit.discountValue")}>
              <AffixInput
                type="number"
                inputMode="decimal"
                min={1}
                prefix={formik.values.discount_type === "percent" ? undefined : "$"}
                suffix={formik.values.discount_type === "percent" ? "%" : "MXN"}
                {...formik.getFieldProps("discount_value")}
              />
              {err("discount_value") ? <p className="text-[11px] text-destructive">{err("discount_value")}</p> : null}
            </FieldRow>
            <div className="col-span-2">
              <FieldRow fullWidth label={t("staffPortal.eventEdit.batchUsesPerCode")}>
                <Input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  placeholder={t("staffPortal.eventEdit.batchUsesUnlimited")}
                  {...formik.getFieldProps("uses_per_code")}
                />
                <p className="text-[11px] text-muted-foreground">{t("staffPortal.eventEdit.batchUsesHint")}</p>
                {err("uses_per_code") ? <p className="text-[11px] text-destructive">{err("uses_per_code")}</p> : null}
              </FieldRow>
            </div>
            <FieldRow label={t("staffPortal.eventEdit.couponValidFrom")}>
              <DateTimePickerField
                value={formik.values.valid_from_local}
                onChange={(v) => void formik.setFieldValue("valid_from_local", v)}
                defaultTime="00:00"
                minuteStep={5}
                clearable
              />
            </FieldRow>
            <FieldRow label={t("staffPortal.eventEdit.couponValidUntil")}>
              <DateTimePickerField
                value={formik.values.valid_until_local}
                onChange={(v) => void formik.setFieldValue("valid_until_local", v)}
                defaultTime="23:55"
                minuteStep={5}
                clearable
              />
              {err("valid_until_local") ? <p className="text-[11px] text-destructive">{err("valid_until_local")}</p> : null}
            </FieldRow>
            <p className="col-span-2 text-[11px] text-muted-foreground">
              {t("staffPortal.eventEdit.couponTimezoneNote", { timeZone })}
            </p>
            <DialogFooter className="col-span-2">
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                {t("common.cancel")}
              </Button>
              <Button type="submit" disabled={saving} className="gap-1.5">
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Layers className="h-4 w-4" />}
                {t("staffPortal.eventEdit.batchCreateCta", { count: Number(formik.values.quantity) || 0 })}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit dates */}
      <Dialog open={Boolean(editing)} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("staffPortal.eventEdit.batchEditDates")}</DialogTitle>
            <DialogDescription>{editing?.name}</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3 [&>*]:min-w-0">
            <FieldRow label={t("staffPortal.eventEdit.couponValidFrom")}>
              <DateTimePickerField value={editFrom} onChange={setEditFrom} defaultTime="00:00"
                minuteStep={5} clearable />
            </FieldRow>
            <FieldRow label={t("staffPortal.eventEdit.couponValidUntil")}>
              <DateTimePickerField value={editUntil} onChange={setEditUntil} defaultTime="23:55"
                minuteStep={5} clearable />
            </FieldRow>
          </div>
          {editFrom && editUntil && editUntil <= editFrom ? (
            <p className="text-[11px] text-destructive">{t("staffPortal.eventEdit.validation.validityOrder")}</p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setEditing(null)}>
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              disabled={saving || Boolean(editFrom && editUntil && editUntil <= editFrom)}
              onClick={async () => {
                if (!editing) return;
                if (await onUpdateDates(editing, editFrom || null, editUntil || null)) setEditing(null);
              }}
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : t("staffPortal.eventEdit.batchSaveDates")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
