import type {
  DiscountValidateResponse,
  EventCategory,
  EventExtra,
  FeePresentation,
} from "@shared/api";
import { computeGroupOrderPreview, type GroupOrderPreview } from "@shared/groupOrderPricing";
import type { FeeContext } from "@shared/feePlans";
import type { GroupParticipantDraft } from "@/store/slices/groupRegistrationCheckoutSlice";

/** Group wizard drafts → order preview (single source for review + pay button). */
export function previewGroupOrder(opts: {
  participants: GroupParticipantDraft[];
  categories: EventCategory[];
  eventExtras: EventExtra[];
  serviceFeePercent: number;
  feePresentation: FeePresentation;
  discount: DiscountValidateResponse | null;
  /** v2 fee plan context (participants is derived from paid lines). */
  feeContext?: FeeContext | null;
}): GroupOrderPreview {
  return computeGroupOrderPreview({
    lines: opts.participants
      .filter((p) => p.categoryId > 0)
      .map((p) => ({
        lineId: p.lineId,
        categoryPriceCents: Number(
          opts.categories.find((c) => c.id === p.categoryId)?.price_cents ?? 0,
        ),
        extras: (p.selectedExtras ?? []).map((sel) => {
          const extra = opts.eventExtras.find((e) => e.id === sel.extraId);
          return {
            name: extra?.name ?? "",
            quantity: sel.quantity,
            unitPriceCents: Number(extra?.price_cents ?? 0),
          };
        }),
      })),
    serviceFeePercent: opts.serviceFeePercent,
    feePresentation: opts.feePresentation,
    feeContext: opts.feeContext,
    discount: opts.discount
      ? {
          discountType: opts.discount.discountType,
          discountValue: opts.discount.discountValue,
          appliesTo: opts.discount.appliesTo,
        }
      : null,
  });
}
