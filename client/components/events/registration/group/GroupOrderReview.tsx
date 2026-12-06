import { useTranslation } from "react-i18next";
import { BadgeCheck, Loader2, Pencil, Receipt, Tag, X } from "lucide-react";
import type { EventCategory, FeePresentation } from "@shared/api";
import type { GroupOrderPreview } from "@shared/groupOrderPricing";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatPriceMxn } from "@/utils/eventFormat";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  setGroupDiscountCode,
  validateGroupDiscountCode,
  type GroupParticipantDraft,
} from "@/store/slices/groupRegistrationCheckoutSlice";

interface GroupOrderReviewProps {
  slug: string;
  participants: GroupParticipantDraft[];
  categories: EventCategory[];
  feePresentation: FeePresentation;
  /** From `previewGroupOrder` — the wizard reuses its total on the pay button. */
  preview: GroupOrderPreview;
  participantLabel: (p: GroupParticipantDraft, index: number) => string;
  onEditParticipant: (index: number) => void;
}

/**
 * Order review: what each person gets and exactly what will be charged
 * (same math as the server — fee and discount on the order subtotal).
 */
export default function GroupOrderReview({
  slug,
  participants,
  categories,
  feePresentation,
  preview,
  participantLabel,
  onEditParticipant,
}: GroupOrderReviewProps) {
  const { t, i18n } = useTranslation();
  const dispatch = useAppDispatch();
  const { discountCode, discountPreview, loadingDiscount, discountError } = useAppSelector(
    (s) => s.groupRegistration,
  );
  const lang = i18n.language;

  const applyDiscount = () => {
    const code = discountCode.trim();
    const categoryId = participants.find((p) => p.categoryId > 0)?.categoryId;
    if (!code || !categoryId) return;
    void dispatch(validateGroupDiscountCode({ slug, code, categoryId }));
  };

  const absorbAll = feePresentation === "absorb_all";

  return (
    <div className="space-y-4">
      <ul className="space-y-2.5">
        {participants.map((p, i) => {
          const line = preview.lines.find((l) => l.lineId === p.lineId);
          const category = categories.find((c) => c.id === p.categoryId);
          const label = participantLabel(p, i);
          return (
            <li
              key={p.lineId}
              className="rounded-2xl border border-border bg-card/70 p-3.5 animate-in fade-in-0 slide-in-from-bottom-1 duration-300"
              style={{ animationDelay: `${i * 60}ms`, animationFillMode: "backwards" }}
            >
              <div className="flex items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/15 text-sm font-bold text-primary">
                  {label.trim().charAt(0).toUpperCase() || i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline gap-2">
                    <p className="truncate text-sm font-semibold text-foreground">{label}</p>
                    <span className="ml-auto shrink-0 text-sm font-semibold tabular-nums text-foreground">
                      {formatPriceMxn(line?.categoryPriceCents ?? 0, lang)}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">{category?.name}</p>
                  {line?.extras.map((extra) => (
                    <div
                      key={extra.name}
                      className="mt-1 flex items-baseline gap-2 text-xs text-muted-foreground"
                    >
                      <span className="truncate">
                        + {extra.name}
                        {extra.quantity > 1 ? ` ×${extra.quantity}` : ""}
                      </span>
                      <span className="ml-auto shrink-0 tabular-nums">
                        {extra.totalCents > 0
                          ? formatPriceMxn(extra.totalCents, lang)
                          : t("registrationWizard.extras.free")}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="mt-2 flex justify-end">
                <button
                  type="button"
                  onClick={() => onEditParticipant(i)}
                  className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-semibold text-primary hover:bg-primary/10"
                  aria-label={
                    p.participantType === "self"
                      ? t("groupRegistration.editYourself")
                      : t("groupRegistration.editParticipant", { name: label })
                  }
                >
                  <Pencil className="h-3.5 w-3.5" />
                  {t("groupRegistration.edit")}
                </button>
              </div>
            </li>
          );
        })}
      </ul>

      {/* Discount code */}
      <div className="space-y-1.5">
        <Label htmlFor="group-discount-code">{t("groupRegistration.discountCode")}</Label>
        {discountPreview && !preview.discountError ? (
          <div className="flex items-center gap-2 rounded-xl border border-success/40 bg-success/5 px-3 py-2.5 animate-in fade-in-0 zoom-in-95 duration-200">
            <BadgeCheck className="h-4 w-4 shrink-0 text-success" />
            <span className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">
              {discountPreview.code}
            </span>
            <span className="text-sm font-semibold tabular-nums text-success">
              −{formatPriceMxn(preview.discountAmountCents, lang)}
            </span>
            <button
              type="button"
              onClick={() => dispatch(setGroupDiscountCode(""))}
              className="rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label={t("groupRegistration.removeDiscount")}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ) : (
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Tag className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="group-discount-code"
                value={discountCode}
                onChange={(e) => dispatch(setGroupDiscountCode(e.target.value.toUpperCase()))}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    applyDiscount();
                  }
                }}
                autoCapitalize="characters"
                className="h-11 pl-9 uppercase"
                aria-invalid={Boolean(discountError || preview.discountError) || undefined}
              />
            </div>
            <Button
              type="button"
              variant="outline"
              className="h-11 shrink-0"
              disabled={!discountCode.trim() || loadingDiscount}
              onClick={applyDiscount}
            >
              {loadingDiscount ? <Loader2 className="h-4 w-4 animate-spin" /> : t("groupRegistration.applyDiscount")}
            </Button>
          </div>
        )}
        {discountError || preview.discountError ? (
          <p className="text-xs text-destructive">{discountError || preview.discountError}</p>
        ) : null}
      </div>

      {/* Totals */}
      <div className="rounded-2xl border border-border bg-muted/30 p-4 space-y-2 text-sm">
        <div className="flex items-center gap-2 text-muted-foreground">
          <Receipt className="h-4 w-4 text-primary" />
          <span className="font-semibold text-foreground">
            {t("groupRegistration.orderSummary", { count: preview.lines.length })}
          </span>
        </div>
        <div className="flex justify-between text-muted-foreground">
          <span>{t("groupRegistration.subtotal")}</span>
          <span className="tabular-nums">{formatPriceMxn(preview.subtotalCents, lang)}</span>
        </div>
        {!absorbAll ? (
          <div className="flex justify-between text-muted-foreground">
            <span>{t("eventDetail.serviceFee")}</span>
            <span className="tabular-nums">{formatPriceMxn(preview.serviceFeeCents, lang)}</span>
          </div>
        ) : null}
        {preview.discountAmountCents > 0 ? (
          <div className="flex justify-between text-success">
            <span>{t("registrationWizard.checkout.discountApplied")}</span>
            <span className="tabular-nums">−{formatPriceMxn(preview.discountAmountCents, lang)}</span>
          </div>
        ) : null}
        <div className="flex items-baseline justify-between border-t border-border pt-2">
          <span className="font-bold text-foreground">{t("eventDetail.total")}</span>
          <span
            key={preview.totalCents}
            className="text-xl font-bold tabular-nums text-primary animate-in fade-in-0 duration-300"
          >
            {formatPriceMxn(preview.totalCents, lang)}
          </span>
        </div>
      </div>
    </div>
  );
}

