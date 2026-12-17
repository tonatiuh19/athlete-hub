import { V2_MIN_PAID_PRICE_CENTS, v2PaidPriceTooLow, type FeeContext } from "@shared/feePlans";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Layers, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import StaffEventCategoryFormFields from "@/components/staff/StaffEventCategoryFormFields";
import StaffFormMissingChips from "@/components/staff/StaffFormMissingChips";
import { FieldGroup, SectionShell } from "@/components/staff/event-edit/primitives";
import { Button } from "@/components/ui/button";
import { useFormikDirtyReport } from "@/hooks/use-formik-dirty-report";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  addEventCategory,
  clearCategoryError,
  deleteEventCategory,
  previewEventChangeImpact,
  updateEventCategory,
} from "@/store/slices/staffPortalSlice";
import PublishedChangeImpactDialog, {
  type PublishedChangeConfirm,
} from "@/components/staff/PublishedChangeImpactDialog";
import {
  EVENT_CATEGORY_TEMPLATES,
} from "@/utils/eventCategoryTemplates";
import {
  isCategoryEditDirty,
  isNewCategoryDirty,
} from "@/utils/eventEditUnsavedState";
import {
  validateCategoryDraft,
  validateNewCategory,
} from "@/utils/eventEditDraftSchemas";
import { formatCategoryEligibility } from "@/utils/formatCategoryEligibility";
import { getNumberLocale } from "@/utils/dateLocale";
import {
  athleteFacingCategoryTotalCents,
} from "@/utils/staffFeePresentation";
import type { FeePresentation } from "@shared/checkoutBreakdown";
import { fromDatetimeLocal, toDatetimeLocal } from "@/utils/datetimeLocal";
import { getCategoryFormMissing } from "@/utils/staffFormMissing";
import { formatStaffCategoryError } from "@/utils/staffCategoryError";
import { normalizePriceGroup, suggestPriceGroup } from "@shared/priceTiers";
import type {
  StaffEventCategory,
  StaffEventCategoryInput,
  StaffEventCategoryPatch,
  StaffRole,
} from "@shared/api";
import { formatMoneyCents } from "@/utils/eventFormat";

/**
 * PATCH value for a stage bound edited in a minute-precision local picker: `undefined` when the
 * user left it as loaded (keeps stored seconds), `null` when cleared, else the ISO instant.
 */
function windowBoundPatch(
  local: string,
  stored: string | null | undefined,
): string | null | undefined {
  const loaded = stored ? toDatetimeLocal(stored) : "";
  if (local === loaded) return undefined;
  return local ? fromDatetimeLocal(local) : null;
}

const EMPTY_NEW: StaffEventCategoryInput = {
  name: "",
  price_cents: 0,
  gender_restriction: "any",
  waitlist_enabled: false,
};

export interface StaffEventCategoriesSectionProps {
  eventId: number;
  categories: StaffEventCategory[];
  canManage: boolean;
  staffRole: StaffRole;
  feePresentation?: FeePresentation;
  serviceFeePercent?: number;
  onDirtyChange?: (dirty: boolean) => void;
  /** v2 fee plan context (null = legacy %). Enables the MX$50 minimum for paid tickets. */
  feeContext?: FeeContext | null;
  /** Published event: edits / deletes go through the change-impact modal first. */
  eventPublished?: boolean;
}

type PendingCategoryChange =
  | { kind: "update"; categoryId: number; body: StaffEventCategoryPatch }
  | { kind: "delete"; categoryId: number };

export default function StaffEventCategoriesSection({
  eventId,
  categories,
  canManage,
  staffRole,
  feePresentation = "pass_through",
  serviceFeePercent = 11,
  onDirtyChange,
  feeContext = null,
  eventPublished = false,
}: StaffEventCategoriesSectionProps) {
  const { t, i18n } = useTranslation();
  const dispatch = useAppDispatch();
  const { savingCategory, categoryError, changeImpact } = useAppSelector((s) => s.staffPortal);
  const [pendingChange, setPendingChange] = useState<PendingCategoryChange | null>(null);

  const runCategoryChange = async (
    change: PendingCategoryChange,
    flags?: PublishedChangeConfirm,
  ): Promise<boolean> => {
    if (change.kind === "delete") {
      const result = await dispatch(
        deleteEventCategory({ eventId, categoryId: change.categoryId, role: staffRole, flags }),
      );
      return deleteEventCategory.fulfilled.match(result);
    }
    const result = await dispatch(
      updateEventCategory({
        eventId,
        categoryId: change.categoryId,
        role: staffRole,
        body: flags ? { ...change.body, ...flags } : change.body,
      }),
    );
    // Keep the form open (with the error) when the server rejects the change.
    if (updateEventCategory.fulfilled.match(result)) {
      setEditingCategoryId(null);
      return true;
    }
    return false;
  };

  /** Published events: preview first; the modal confirms when registrants are reached / blocked. */
  const submitCategoryChange = async (change: PendingCategoryChange) => {
    if (eventPublished) {
      const preview = await dispatch(
        previewEventChangeImpact({
          eventId,
          role: staffRole,
          request: {
            category:
              change.kind === "delete"
                ? { id: change.categoryId, delete: true }
                : { id: change.categoryId, patch: change.body },
          },
        }),
      );
      if (
        previewEventChangeImpact.fulfilled.match(preview) &&
        preview.payload.requires_confirmation
      ) {
        setPendingChange(change);
        return;
      }
    }
    await runCategoryChange(change);
  };
  const numLocale = getNumberLocale(i18n.language);

  const [editingCategoryId, setEditingCategoryId] = useState<number | null>(null);
  const [categoryDraft, setCategoryDraft] = useState<StaffEventCategoryPatch>({});
  const [newCategory, setNewCategory] = useState<StaffEventCategoryInput>({
    ...EMPTY_NEW,
  });
  const [newPriceMxn, setNewPriceMxn] = useState("");
  const priceGroupSuggestions = useMemo(
    () =>
      [...new Set(categories.map((c) => normalizePriceGroup(c.price_group)).filter(Boolean) as string[])].sort(),
    [categories],
  );
  const patchNewCategory = (patch: Partial<StaffEventCategoryInput>) =>
    setNewCategory((prev) => ({ ...prev, ...patch }));
  const [newCategoryYupErrors, setNewCategoryYupErrors] = useState<
    Record<string, string>
  >({});
  const [editCategoryYupErrors, setEditCategoryYupErrors] = useState<
    Record<string, string>
  >({});

  const editingCategory =
    editingCategoryId != null
      ? categories.find((c) => c.id === editingCategoryId)
      : undefined;

  const categoriesDirty =
    (editingCategoryId != null &&
      editingCategory != null &&
      isCategoryEditDirty(categoryDraft, editingCategory)) ||
    isNewCategoryDirty(newCategory, newPriceMxn);

  useFormikDirtyReport(categoriesDirty, onDirtyChange);

  const startEditCategory = (c: StaffEventCategory) => {
    dispatch(clearCategoryError());
    setEditingCategoryId(c.id);
    setEditCategoryYupErrors({});
    setCategoryDraft({
      name: c.name,
      description: c.description ?? null,
      price_cents: c.price_cents,
      capacity: c.capacity ?? null,
      distance_km: c.distance_km ?? null,
      gender_restriction: c.gender_restriction ?? "any",
      min_age: c.min_age ?? null,
      max_age: c.max_age ?? null,
      difficulty: c.difficulty ?? null,
      waitlist_enabled: Boolean(c.waitlist_enabled),
      price_group: c.price_group ?? null,
      registration_opens_at: c.registration_opens_at
        ? toDatetimeLocal(c.registration_opens_at)
        : null,
      registration_closes_at: c.registration_closes_at
        ? toDatetimeLocal(c.registration_closes_at)
        : null,
    });
  };

  const handleSaveCategoryEdit = async () => {
    if (editingCategoryId == null) return;
    const yupErrors = validateCategoryDraft({
      ...categoryDraft,
      name: categoryDraft.name ?? "",
      price_cents: categoryDraft.price_cents ?? 0,
    });
    if (Object.keys(yupErrors).length > 0) {
      setEditCategoryYupErrors(yupErrors);
      return;
    }
    setEditCategoryYupErrors({});
    const original = categories.find((c) => c.id === editingCategoryId);
    const opensLocal =
      typeof categoryDraft.registration_opens_at === "string"
        ? categoryDraft.registration_opens_at
        : "";
    const closesLocal =
      typeof categoryDraft.registration_closes_at === "string"
        ? categoryDraft.registration_closes_at
        : "";

    await submitCategoryChange({
      kind: "update",
      categoryId: editingCategoryId,
      body: {
          ...categoryDraft,
          // The picker is minute-precision: only send a bound the user changed, so a stored
          // "…:59:59" stage end is not silently truncated when another field is edited.
          registration_opens_at: windowBoundPatch(
            opensLocal,
            original?.registration_opens_at,
          ),
          registration_closes_at: windowBoundPatch(
            closesLocal,
            original?.registration_closes_at,
          ),
      },
    });
  };

  const handleAddCategory = async () => {
    const priceRaw = newPriceMxn.trim();
    const price_cents =
      priceRaw === "" ? Number.NaN : Math.round(Number(priceRaw) * 100);
    const candidate: StaffEventCategoryInput = {
      ...newCategory,
      name: newCategory.name.trim(),
      price_cents: Number.isFinite(price_cents) ? price_cents : Number.NaN,
      description: newCategory.description?.trim() || undefined,
    };
    const yupErrors = validateNewCategory(candidate);
    if (Object.keys(yupErrors).length > 0) {
      setNewCategoryYupErrors(yupErrors);
      return;
    }
    setNewCategoryYupErrors({});

    await dispatch(
      addEventCategory({
        eventId,
        role: staffRole,
        body: {
          ...candidate,
          price_cents: price_cents as number,
          registration_opens_at:
            typeof candidate.registration_opens_at === "string" &&
            candidate.registration_opens_at
              ? fromDatetimeLocal(candidate.registration_opens_at)
              : null,
          registration_closes_at:
            typeof candidate.registration_closes_at === "string" &&
            candidate.registration_closes_at
              ? fromDatetimeLocal(candidate.registration_closes_at)
              : null,
        },
      }),
    );
    setNewCategory({ ...EMPTY_NEW });
    setNewPriceMxn("");
  };

  const applyTemplate = (templateId: (typeof EVENT_CATEGORY_TEMPLATES)[number]["id"]) => {
    const template = EVENT_CATEGORY_TEMPLATES.find((tpl) => tpl.id === templateId);
    if (!template) return;
    const name = t(`staffPortal.eventEdit.categoryTemplates.${template.nameKey}`);
    patchNewCategory({ name, ...template.defaults });
  };

  const absorbAll = feePresentation === "absorb_all";

  const formatCategoryPriceLine = (priceCents: number) => {
    const listMxn = formatMoneyCents(priceCents, numLocale);
    if (absorbAll) {
      return t("staffPortal.eventEdit.categoryListPriceAbsorb", { price: listMxn });
    }
    const athleteTotal = athleteFacingCategoryTotalCents(
      priceCents,
      serviceFeePercent,
      feePresentation,
      feeContext,
    );
    return t("staffPortal.eventEdit.categoryListPricePassThrough", {
      inscription: listMxn,
      total: formatMoneyCents(athleteTotal, numLocale),
    });
  };
  const newPriceBelowMin =
    Boolean(feeContext) &&
    newPriceMxn !== "" &&
    v2PaidPriceTooLow(Math.round(Number(newPriceMxn) * 100));
  const canAdd =
    Boolean(newCategory.name.trim()) &&
    newPriceMxn !== "" &&
    Number.isFinite(Number(newPriceMxn)) &&
    Number(newPriceMxn) >= 0 &&
    !newPriceBelowMin;

  const newCategoryMissing = getCategoryFormMissing(newCategory, newPriceMxn, {
    idPrefix: "cat-new",
  });
  const editCategoryMissing =
    editingCategoryId != null
      ? getCategoryFormMissing(
          { ...categoryDraft, price_cents: categoryDraft.price_cents },
          categoryDraft.price_cents != null ? categoryDraft.price_cents / 100 : undefined,
          { idPrefix: `cat-edit-${editingCategoryId}` },
        )
      : [];

  return (
    <SectionShell
      title={t("staffPortal.eventEdit.categoriesTitle")}
      hint={t("staffPortal.eventEdit.categoriesSubtitle")}
    >
      {categories.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          {t("staffPortal.eventEdit.noCategories")}
        </p>
      ) : (
        <div className="space-y-2">
          {categories.map((c) => {
            const eligibility = formatCategoryEligibility(c, t);
            return (
              <div
                key={c.id}
                className="rounded-md border border-border p-2.5 space-y-2.5"
              >
                {editingCategoryId === c.id ? (
                  <>
                    <StaffEventCategoryFormFields
                      idPrefix={`cat-edit-${c.id}`}
                      values={categoryDraft}
                      feePresentation={feePresentation}
                      priceGroupSuggestions={priceGroupSuggestions}
                      priceGroupHint={suggestPriceGroup(categoryDraft.name)}
                      onChange={(patch) =>
                        setCategoryDraft((d) => ({ ...d, ...patch }))
                      }
                    />
                    <StaffFormMissingChips items={editCategoryMissing} />
                    {categoryError ? (
                      <p className="text-xs text-destructive" role="alert">
                        {formatStaffCategoryError(categoryError, t)}
                      </p>
                    ) : null}
                    {Object.keys(editCategoryYupErrors).length > 0 ? (
                      <div className="space-y-0.5">
                        {Object.entries(editCategoryYupErrors).map(([k, msg]) => (
                          <p key={k} className="text-[11px] text-destructive">
                            {t(msg)}
                          </p>
                        ))}
                      </div>
                    ) : null}
                    <div className="flex gap-2 pt-0.5">
                      <Button size="sm" onClick={() => void handleSaveCategoryEdit()}>
                        {t("staffPortal.eventEdit.save")}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          dispatch(clearCategoryError());
                          setEditingCategoryId(null);
                        }}
                      >
                        {t("common.cancel")}
                      </Button>
                    </div>
                  </>
                ) : (
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 space-y-0.5">
                      <p className="flex flex-wrap items-center gap-1.5 text-sm font-medium leading-tight">
                        {c.name}
                        {c.price_group ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                            <Layers className="h-3 w-3" aria-hidden />
                            {c.price_group}
                          </span>
                        ) : null}
                      </p>
                      <p className="text-[11px] text-muted-foreground leading-snug">
                        {formatCategoryPriceLine(c.price_cents)} ·{" "}
                        {c.sold_count}
                        {c.capacity != null ? ` / ${c.capacity}` : ""}{" "}
                        {t("staffPortal.dashboard.registered").toLowerCase()}
                        {Boolean(c.waitlist_enabled)
                          ? ` · ${t("staffPortal.eventEdit.waitlistOn")}`
                          : ""}
                      </p>
                      {eligibility.length > 0 ? (
                        <div className="flex flex-wrap gap-1 pt-0.5">
                          {eligibility.map((tag) => (
                            <span
                              key={tag}
                              className="text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded-md bg-secondary text-secondary-foreground"
                            >
                              {tag}
                            </span>
                          ))}
                        </div>
                      ) : null}
                      {c.description ? (
                        <p className="text-[11px] text-muted-foreground line-clamp-2">
                          {c.description}
                        </p>
                      ) : null}
                    </div>
                    {canManage ? (
                      <div className="flex gap-0.5 shrink-0">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          aria-label={t("staffPortal.eventEdit.editCategoryAria", { name: c.name })}
                          onClick={() => startEditCategory(c)}
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-destructive"
                          aria-label={t("staffPortal.eventEdit.deleteCategoryAria", { name: c.name })}
                          onClick={() => void submitCategoryChange({ kind: "delete", categoryId: c.id })}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                    ) : null}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {canManage ? (
        <>
          <FieldGroup
            title={t("staffPortal.eventEdit.categoryTemplatesTitle")}
            hint={t("staffPortal.eventEdit.categoryTemplatesHint")}
          >
            <div className="flex flex-wrap gap-1.5">
              {EVENT_CATEGORY_TEMPLATES.map((tpl) => (
                <Button
                  key={tpl.id}
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 text-xs"
                  onClick={() => applyTemplate(tpl.id)}
                >
                  {t(`staffPortal.eventEdit.categoryTemplates.${tpl.nameKey}`)}
                </Button>
              ))}
            </div>
          </FieldGroup>

          <FieldGroup title={t("staffPortal.eventEdit.addCategory")}>
            {categoryError && editingCategoryId == null ? (
              <p className="text-xs text-destructive" role="alert">
                {formatStaffCategoryError(categoryError, t)}
              </p>
            ) : null}
            <div className="space-y-2.5">
              <StaffEventCategoryFormFields
                idPrefix="cat-new"
                values={newCategory}
                feePresentation={feePresentation}
                priceGroupSuggestions={priceGroupSuggestions}
                priceGroupHint={suggestPriceGroup(newCategory.name)}
                onChange={patchNewCategory}
                priceDisplay={newPriceMxn}
                onPriceChange={setNewPriceMxn}
              />
              {feeContext ? (
                <p
                  className={
                    newPriceBelowMin
                      ? "text-[11px] text-destructive"
                      : "text-[11px] text-muted-foreground"
                  }
                >
                  {t("staffPortal.eventEdit.minPaidPriceHint", {
                    amount: formatMoneyCents(V2_MIN_PAID_PRICE_CENTS, numLocale),
                  })}
                </p>
              ) : null}
              <StaffFormMissingChips
                items={newCategoryMissing}
                showCompleteState={canAdd}
              />
              {Object.keys(newCategoryYupErrors).length > 0 ? (
                <div className="space-y-0.5">
                  {Object.entries(newCategoryYupErrors).map(([k, msg]) => (
                    <p key={k} className="text-[11px] text-destructive">
                      {t(msg)}
                    </p>
                  ))}
                </div>
              ) : null}
              <Button
                type="button"
                onClick={() => void handleAddCategory()}
                disabled={savingCategory || !canAdd}
                className="w-full sm:w-auto"
              >
                {savingCategory ? (
                  <Loader2 className="w-4 h-4 animate-spin mr-2" />
                ) : (
                  <Plus className="w-4 h-4 mr-2" />
                )}
                {t("staffPortal.eventEdit.addCategorySubmit")}
              </Button>
            </div>
          </FieldGroup>
        </>
      ) : null}
      <PublishedChangeImpactDialog
        open={pendingChange != null}
        impact={changeImpact}
        canForce={staffRole === "admin"}
        saving={savingCategory}
        onCancel={() => setPendingChange(null)}
        onConfirm={(choice) => {
          if (!pendingChange) return;
          void runCategoryChange(pendingChange, choice).then((ok) => {
            if (ok) setPendingChange(null);
          });
        }}
      />
    </SectionShell>
  );
}
