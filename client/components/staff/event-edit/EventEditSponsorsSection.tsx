import type { MutableRefObject } from "react";
import { useFormik, getIn } from "formik";
import { useEffect, useMemo, useState } from "react";
import { ImageIcon, Link2, Loader2, Plus, Save, Trash2 } from "lucide-react";
import EventAssetUpload from "@/components/staff/EventAssetUpload";
import { SectionShell } from "@/components/staff/event-edit/primitives";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useFormikDirtyReport } from "@/hooks/use-formik-dirty-report";
import {
  sponsorsFormSchema,
  type SponsorsFormValues,
} from "@/utils/eventEditDraftSchemas";
import { stableJson } from "@/utils/eventEditUnsavedState";
import { normalizeWebsiteInput, reindexPendingAfterRemoval } from "@/utils/sponsorDrafts";
import type { EventSponsorInput, SponsorTier } from "@shared/api";

export type EventEditSponsorsTranslate = (
  key: string,
  opts?: Record<string, unknown>,
) => string;

export interface EventEditSponsorsSectionProps {
  initialSponsors: EventSponsorInput[];
  sponsorPendingRef: MutableRefObject<Map<number, File>>;
  sponsorsError: string | null;
  savingSponsors: boolean;
  uploadingAssets: boolean;
  isAdmin: boolean;
  /** Resolve `false` to keep the form dirty (e.g. a logo upload failed). */
  onSave: (sponsors: EventSponsorInput[]) => void | boolean | Promise<void | boolean>;
  createBlobPreviewUrl: (file: File) => string;
  t: EventEditSponsorsTranslate;
  onDirtyChange?: (dirty: boolean) => void;
}

let rowIdSeq = 0;
const newRowId = () => `sponsor-row-${++rowIdSeq}`;

function fieldError(
  t: EventEditSponsorsTranslate,
  errors: unknown,
  path: string,
  submitCount: number,
): string | null {
  if (submitCount < 1) return null;
  const msg = getIn(errors, path);
  return typeof msg === "string" ? t(msg) : null;
}

export default function EventEditSponsorsSection({
  initialSponsors,
  sponsorPendingRef,
  sponsorsError,
  savingSponsors,
  uploadingAssets,
  isAdmin,
  onSave,
  createBlobPreviewUrl,
  t,
  onDirtyChange,
}: EventEditSponsorsSectionProps) {
  const [pendingUploadTick, setPendingUploadTick] = useState(0);
  const bumpPendingUploads = () => setPendingUploadTick((n) => n + 1);

  const formik = useFormik<SponsorsFormValues>({
    initialValues: { sponsors: initialSponsors },
    enableReinitialize: true,
    validationSchema: sponsorsFormSchema,
    validateOnChange: false,
    validateOnBlur: false,
    onSubmit: async (values, helpers) => {
      const saved = await onSave(values.sponsors as EventSponsorInput[]);
      if (saved === false) return;
      helpers.resetForm({ values: { sponsors: values.sponsors } });
    },
  });

  const sponsors = formik.values.sponsors as EventSponsorInput[];

  const sponsorsDirty = useMemo(
    () =>
      stableJson(sponsors) !== stableJson(initialSponsors) ||
      sponsorPendingRef.current.size > 0,
    [sponsors, initialSponsors, sponsorPendingRef, pendingUploadTick],
  );

  useFormikDirtyReport(sponsorsDirty, onDirtyChange);

  const setSponsors = (next: EventSponsorInput[]) => {
    void formik.setFieldValue("sponsors", next);
  };

  // Stable row keys: index keys made a deleted row's upload state jump to the next sponsor.
  const [rowIds, setRowIds] = useState<string[]>(() => initialSponsors.map(newRowId));
  useEffect(() => {
    setRowIds(initialSponsors.map(newRowId));
  }, [initialSponsors]);
  const rowKey = (i: number) => rowIds[i] ?? `sponsor-row-fallback-${i}`;
  /** Rows showing the "paste image URL" field (keyed by row id). */
  const [urlRows, setUrlRows] = useState<Set<string>>(() => new Set());

  const removeSponsor = (i: number) => {
    sponsorPendingRef.current = reindexPendingAfterRemoval(sponsorPendingRef.current, i);
    setRowIds((ids) => ids.filter((_, idx) => idx !== i));
    setSponsors(sponsors.filter((_, idx) => idx !== i));
    bumpPendingUploads();
  };

  const updateSponsor = (i: number, patch: Partial<EventSponsorInput>) => {
    const next = [...sponsors];
    next[i] = { ...next[i], ...patch };
    setSponsors(next);
  };

  return (
    <SectionShell
      title={t("staffPortal.eventEdit.sponsorsTitle")}
      hint={t("staffPortal.eventEdit.sponsorsHelp")}
    >
      {sponsorsError ? (
        <p className="text-xs text-destructive">{sponsorsError}</p>
      ) : null}

      <div className="space-y-2">
        {sponsors.map((s, i) => {
          const nameErr = fieldError(
            t,
            formik.errors,
            `sponsors.${i}.name`,
            formik.submitCount,
          );
          const websiteErr = fieldError(
            t,
            formik.errors,
            `sponsors.${i}.website_url`,
            formik.submitCount,
          );
          const id = rowKey(i);
          const logo = s.logo_url?.trim() ? s.logo_url : null;
          const isLocalPreview = Boolean(logo?.startsWith("blob:"));
          const showUrlField = urlRows.has(id) && !isLocalPreview;
          return (
            <div key={id} className="space-y-2 rounded-xl border border-border/70 bg-card/40 p-3">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
                {/* Same white chip as the public page — what you see is what athletes see. */}
                <div className="flex h-16 w-full shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-logo-surface px-3 sm:w-44">
                  {logo ? (
                    <img src={logo} alt="" className="max-h-12 max-w-full object-contain" />
                  ) : (
                    <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <ImageIcon className="h-4 w-4" />
                      {t("staffPortal.eventEdit.sponsorNoLogo")}
                    </span>
                  )}
                </div>

                <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-3">
                  <Input
                    className="sm:col-span-3"
                    placeholder={t("staffPortal.eventEdit.sponsorName")}
                    aria-label={t("staffPortal.eventEdit.sponsorName")}
                    value={s.name}
                    onChange={(e) => updateSponsor(i, { name: e.target.value })}
                  />
                  <Input
                    className="sm:col-span-2"
                    type="url"
                    inputMode="url"
                    placeholder={t("staffPortal.eventEdit.sponsorWebsitePlaceholder")}
                    aria-label={t("staffPortal.eventEdit.sponsorWebsite")}
                    aria-invalid={websiteErr ? true : undefined}
                    value={s.website_url ?? ""}
                    onChange={(e) => updateSponsor(i, { website_url: e.target.value })}
                    onBlur={(e) => {
                      const normalized = normalizeWebsiteInput(e.target.value);
                      if (normalized !== e.target.value) updateSponsor(i, { website_url: normalized });
                    }}
                  />
                  <Select
                    value={s.tier ?? "partner"}
                    onValueChange={(v) => updateSponsor(i, { tier: v as SponsorTier })}
                  >
                    <SelectTrigger className="sm:col-span-1">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(
                        ["title", "gold", "silver", "bronze", "partner"] as SponsorTier[]
                      ).map((tier) => (
                        <SelectItem key={tier} value={tier}>
                          {t(`staffPortal.eventEdit.sponsorTier.${tier}`)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-9 w-9 shrink-0 self-end text-destructive sm:self-start"
                  aria-label={t("staffPortal.eventEdit.removeSponsor")}
                  onClick={() => removeSponsor(i)}
                >
                  <Trash2 className="w-4 h-4" />
                </Button>
              </div>

              <EventAssetUpload
                kind="image"
                imageRole="sponsor"
                staffIsAdmin={isAdmin}
                compact
                previewUrl={logo}
                onSelectFile={(file) => {
                  sponsorPendingRef.current.set(i, file);
                  updateSponsor(i, { logo_url: createBlobPreviewUrl(file) });
                  bumpPendingUploads();
                }}
                onClear={() => {
                  sponsorPendingRef.current.delete(i);
                  updateSponsor(i, { logo_url: "" });
                  bumpPendingUploads();
                }}
              />

              {isLocalPreview ? null : showUrlField ? (
                <Input
                  type="url"
                  inputMode="url"
                  placeholder={t("staffPortal.eventEdit.sponsorLogoUrlPlaceholder")}
                  aria-label={t("staffPortal.eventEdit.sponsorLogo")}
                  value={s.logo_url ?? ""}
                  onChange={(e) => updateSponsor(i, { logo_url: e.target.value })}
                />
              ) : (
                <button
                  type="button"
                  className="inline-flex items-center gap-1 text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                  onClick={() => setUrlRows((prev) => new Set(prev).add(id))}
                >
                  <Link2 className="h-3 w-3" />
                  {t("staffPortal.eventEdit.sponsorLogoUseUrl")}
                </button>
              )}

              {(nameErr || websiteErr) && (
                <div className="flex flex-wrap gap-x-3 px-0.5">
                  {nameErr ? (
                    <p className="text-[11px] text-destructive">{nameErr}</p>
                  ) : null}
                  {websiteErr ? (
                    <p className="text-[11px] text-destructive">{websiteErr}</p>
                  ) : null}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="flex flex-col sm:flex-row gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            setRowIds((ids) => [...ids, newRowId()]);
            setSponsors([
              ...sponsors,
              { name: "", tier: "partner", sort_order: sponsors.length },
            ]);
          }}
        >
          <Plus className="w-3.5 h-3.5 mr-1.5" />
          {t("staffPortal.eventEdit.addSponsor")}
        </Button>
        <Button
          type="button"
          size="sm"
          onClick={() => void formik.submitForm()}
          disabled={savingSponsors || uploadingAssets}
        >
          {savingSponsors ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
          ) : (
            <Save className="w-3.5 h-3.5 mr-1.5" />
          )}
          {t("staffPortal.eventEdit.saveSponsors")}
        </Button>
      </div>
    </SectionShell>
  );
}
