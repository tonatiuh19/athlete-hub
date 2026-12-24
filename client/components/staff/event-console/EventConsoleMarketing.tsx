import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useFormik } from "formik";
import * as Yup from "yup";
import { toast } from "sonner";
import {
  BarChart3,
  CheckCircle2,
  KeyRound,
  Loader2,
  Lock,
  Radar,
  ShieldCheck,
  Target,
  Trash2,
  Zap,
} from "lucide-react";
import { FaFacebook, FaGoogle, FaTiktok } from "react-icons/fa";
import MetaHelmet from "@/components/MetaHelmet";
import { useEventConsoleRequired } from "@/components/staff/event-console/EventConsoleContext";
import EventConsoleSectionHeader from "@/components/staff/event-console/EventConsoleSectionHeader";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useEnsureStaffEventDetail } from "@/hooks/useEnsureStaffEventDetail";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  clearEventTrackingFeedback,
  fetchEventTracking,
  saveEventTracking,
  setEventTrackingAdminLock,
  testEventTracking,
} from "@/store/slices/eventTrackingSlice";
import type { StaffRole } from "@shared/api";
import {
  normalizeTrackingId,
  TRACKING_ID_PATTERNS,
  type StaffEventTrackingSettings,
  type StaffEventTrackingUpdateRequest,
  type TrackingIdField,
} from "@shared/eventTracking";
import { cn } from "@/lib/utils";

type FormValues = {
  isEnabled: boolean;
  metaPixelId: string;
  metaCapiToken: string;
  ga4MeasurementId: string;
  tiktokPixelId: string;
  tiktokAccessToken: string;
  googleAdsConversionId: string;
  googleAdsConversionLabel: string;
};

function valuesFrom(s: StaffEventTrackingSettings | null): FormValues {
  return {
    isEnabled: s?.isEnabled ?? true,
    metaPixelId: s?.metaPixelId ?? "",
    metaCapiToken: "",
    ga4MeasurementId: s?.ga4MeasurementId ?? "",
    tiktokPixelId: s?.tiktokPixelId ?? "",
    tiktokAccessToken: "",
    googleAdsConversionId: s?.googleAdsConversionId ?? "",
    googleAdsConversionLabel: s?.googleAdsConversionLabel ?? "",
  };
}

const T = "staffPortal.eventConsole.tracking";

export default function EventConsoleMarketing() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const { eventId } = useEventConsoleRequired();
  const { role } = useAppSelector((s) => s.staffAuth);
  const staffRole: StaffRole = role === "admin" ? "admin" : "organizer";
  const isAdmin = staffRole === "admin";
  const { event } = useEnsureStaffEventDetail(eventId);
  const { settings, loading, saving, testing, error, testResult } = useAppSelector((s) => s.eventTracking);
  const current = settings?.eventId === eventId ? settings : null;

  // Tokens: pending removal is explicit (the input is always blank: tokens are write-only).
  const [removeMetaToken, setRemoveMetaToken] = useState(false);
  const [removeTiktokToken, setRemoveTiktokToken] = useState(false);
  const [testCodes, setTestCodes] = useState({ meta: "", tiktok: "" });
  const [lockReason, setLockReason] = useState("");

  useEffect(() => {
    dispatch(fetchEventTracking({ eventId, role: staffRole }));
    return () => {
      dispatch(clearEventTrackingFeedback());
    };
  }, [dispatch, eventId, staffRole]);

  const idTest = (field: TrackingIdField) =>
    Yup.string().test("tracking-id", t(`${T}.errors.invalid.${field}`), (v) => {
      const n = normalizeTrackingId(field, v ?? "");
      return n === null || TRACKING_ID_PATTERNS[field].test(n);
    });
  const tokenTest = (field: "metaCapiToken" | "tiktokAccessToken") =>
    Yup.string().test("token", t(`${T}.errors.invalid.${field}`), (v) => !v?.trim() || TRACKING_ID_PATTERNS.serverToken.test(v.trim()));

  const schema = useMemo(
    () =>
      Yup.object({
        metaPixelId: idTest("metaPixelId"),
        metaCapiToken: tokenTest("metaCapiToken").test("needs-pixel", t(`${T}.errors.tokenNeedsPixel`), function (v) {
          return !v?.trim() || Boolean(this.parent.metaPixelId?.trim());
        }),
        ga4MeasurementId: idTest("ga4MeasurementId"),
        tiktokPixelId: idTest("tiktokPixelId"),
        tiktokAccessToken: tokenTest("tiktokAccessToken").test("needs-pixel", t(`${T}.errors.tokenNeedsPixel`), function (v) {
          return !v?.trim() || Boolean(this.parent.tiktokPixelId?.trim());
        }),
        googleAdsConversionId: idTest("googleAdsConversionId"),
        googleAdsConversionLabel: idTest("googleAdsConversionLabel").test("needs-id", t(`${T}.errors.labelNeedsId`), function (v) {
          return !v?.trim() || Boolean(this.parent.googleAdsConversionId?.trim());
        }),
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [t],
  );

  // Stable identity: enableReinitialize resets the form whenever this object changes.
  const initialValues = useMemo(() => valuesFrom(current), [current]);

  const formik = useFormik<FormValues>({
    initialValues,
    enableReinitialize: true,
    validationSchema: schema,
    onSubmit: async (v) => {
      const body: StaffEventTrackingUpdateRequest = {
        isEnabled: v.isEnabled,
        metaPixelId: v.metaPixelId.trim() || null,
        ga4MeasurementId: v.ga4MeasurementId.trim() || null,
        tiktokPixelId: v.tiktokPixelId.trim() || null,
        googleAdsConversionId: v.googleAdsConversionId.trim() || null,
        googleAdsConversionLabel: v.googleAdsConversionLabel.trim() || null,
      };
      // A pixel removed → its token goes too (a token alone does nothing).
      if (v.metaCapiToken.trim()) body.metaCapiToken = v.metaCapiToken.trim();
      else if (removeMetaToken || !body.metaPixelId) body.metaCapiToken = null;
      if (v.tiktokAccessToken.trim()) body.tiktokAccessToken = v.tiktokAccessToken.trim();
      else if (removeTiktokToken || !body.tiktokPixelId) body.tiktokAccessToken = null;
      const r = await dispatch(saveEventTracking({ eventId, role: staffRole, body }));
      if (saveEventTracking.fulfilled.match(r)) {
        setRemoveMetaToken(false);
        setRemoveTiktokToken(false);
        toast.success(t(`${T}.saved`));
      }
    },
  });

  const serverError = error?.field ? null : error?.message;
  const fieldError = (name: keyof FormValues) =>
    (formik.touched[name] && formik.errors[name]) || (error?.field === name ? error.message : null);

  const runTest = (provider: "meta" | "tiktok") => {
    const code = testCodes[provider].trim();
    void dispatch(testEventTracking({ eventId, role: staffRole, body: { provider, ...(code ? { testEventCode: code } : {}) } }));
  };

  const idField = (name: keyof FormValues, labelKey: string, placeholder: string, hintKey?: string) => (
    <div className="space-y-1.5">
      <Label htmlFor={`trk-${name}`}>{t(labelKey)}</Label>
      <Input
        id={`trk-${name}`}
        name={name}
        value={formik.values[name] as string}
        onChange={formik.handleChange}
        onBlur={formik.handleBlur}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
        inputMode={name === "metaPixelId" ? "numeric" : "text"}
        className="font-mono"
        aria-invalid={Boolean(fieldError(name))}
        data-testid={`tracking-${name}`}
      />
      {fieldError(name) ? (
        <p className="text-xs text-destructive" role="alert">{fieldError(name)}</p>
      ) : hintKey ? (
        <p className="text-xs text-muted-foreground">{t(hintKey)}</p>
      ) : null}
    </div>
  );

  const tokenField = (
    name: "metaCapiToken" | "tiktokAccessToken",
    configured: boolean,
    last4: string | null,
    removing: boolean,
    setRemoving: (v: boolean) => void,
  ) => (
    <div className="space-y-1.5">
      <Label htmlFor={`trk-${name}`} className="flex items-center gap-1.5">
        <KeyRound className="h-3.5 w-3.5" />
        {t(`${T}.fields.${name}`)}
      </Label>
      <div className="flex gap-2">
        <Input
          id={`trk-${name}`}
          name={name}
          type="password"
          value={formik.values[name]}
          onChange={(e) => {
            formik.handleChange(e);
            if (e.target.value) setRemoving(false);
          }}
          onBlur={formik.handleBlur}
          placeholder={
            configured && !removing ? t(`${T}.tokenConfigured`, { last4: last4 ?? "" }) : t(`${T}.tokenPlaceholder`)
          }
          autoComplete="new-password"
          spellCheck={false}
          className="font-mono"
          aria-invalid={Boolean(fieldError(name))}
          data-testid={`tracking-${name}`}
        />
        {configured && !removing ? (
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => {
              setRemoving(true);
              void formik.setFieldValue(name, "");
            }}
            aria-label={t(`${T}.removeToken`)}
            title={t(`${T}.removeToken`)}
            data-testid={`tracking-${name}-remove`}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        ) : null}
      </div>
      {fieldError(name) ? (
        <p className="text-xs text-destructive" role="alert">{fieldError(name)}</p>
      ) : removing ? (
        <p className="text-xs text-destructive">{t(`${T}.tokenWillBeRemoved`)}</p>
      ) : (
        <p className="text-xs text-muted-foreground">{t(`${T}.hints.${name}`)}</p>
      )}
    </div>
  );

  const testBlock = (provider: "meta" | "tiktok", ready: boolean) => (
    <div className="rounded-xl border border-dashed border-border p-3 space-y-2">
      <p className="text-xs font-semibold text-muted-foreground">{t(`${T}.test.title`)}</p>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          value={testCodes[provider]}
          onChange={(e) => setTestCodes((c) => ({ ...c, [provider]: e.target.value }))}
          placeholder={t(provider === "meta" ? `${T}.test.codeOptional` : `${T}.test.codeRequired`)}
          className="font-mono sm:max-w-[220px]"
          autoComplete="off"
          data-testid={`tracking-test-code-${provider}`}
        />
        <Button
          type="button"
          variant="secondary"
          disabled={!ready || testing !== null || formik.dirty}
          onClick={() => runTest(provider)}
          data-testid={`tracking-test-${provider}`}
        >
          {testing === provider ? <Loader2 className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" />}
          {t(`${T}.test.cta`)}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        {!ready ? t(`${T}.test.needsSaved`) : formik.dirty ? t(`${T}.test.saveFirst`) : t(`${T}.test.hint.${provider}`)}
      </p>
      {testResult?.provider === provider ? (
        <p
          role="status"
          data-testid={`tracking-test-result-${provider}`}
          className={cn("text-sm font-medium", testResult.ok ? "text-success" : "text-destructive")}
        >
          {t(`${T}.test.result.${testResult.result}`)}
          {testResult.message ? ` — ${testResult.message}` : ""}
        </p>
      ) : null}
    </div>
  );

  const providerCard = (
    icon: React.ReactNode,
    title: string,
    active: boolean,
    body: React.ReactNode,
    testId: string,
  ) => (
    <section className="rounded-2xl border border-border bg-card p-5 space-y-4 min-w-0" data-testid={testId}>
      <div className="flex items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 font-semibold">
          {icon}
          {title}
        </h3>
        <Badge variant={active ? "default" : "outline"} className={cn("shrink-0 whitespace-nowrap", active && "border-success/40 bg-success/15 text-success")}>
          {active ? t(`${T}.status.active`) : t(`${T}.status.off`)}
        </Badge>
      </div>
      {body}
    </section>
  );

  const on = formik.values.isEnabled && !current?.adminDisabled;

  return (
    <div className="space-y-6 animate-slide-up min-w-0">
      <MetaHelmet title={t(`${T}.title`)} />
      <EventConsoleSectionHeader
        title={t(`${T}.title`)}
        subdomain={event?.subdomain}
        subdomainLive={event?.status === "published" || event?.status === "completed"}
      />

      <div className="rounded-2xl border border-primary/25 bg-gradient-to-br from-primary/10 via-card to-card p-5 md:p-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div className="space-y-2 min-w-0">
            <div className="inline-flex items-center gap-2 text-primary">
              <Radar className="h-4 w-4" />
              <span className="text-xs font-bold uppercase tracking-wider">{t(`${T}.heroBadge`)}</span>
            </div>
            <h2 className="text-lg font-bold text-foreground">{t(`${T}.heroTitle`)}</h2>
            <p className="text-sm text-muted-foreground max-w-2xl">{t(`${T}.heroBody`)}</p>
          </div>
          <label className="flex shrink-0 items-center gap-3 rounded-xl border border-border bg-card px-4 py-3">
            <Switch
              checked={formik.values.isEnabled}
              onCheckedChange={(v) => void formik.setFieldValue("isEnabled", v)}
              disabled={!current}
              data-testid="tracking-enabled"
            />
            <span className="text-sm font-medium">{t(`${T}.enabled`)}</span>
          </label>
        </div>
      </div>

      {current?.adminDisabled ? (
        <Alert variant="destructive" data-testid="tracking-admin-locked">
          <Lock className="h-4 w-4" />
          <AlertTitle>{t(`${T}.adminLocked.title`)}</AlertTitle>
          <AlertDescription>
            {t(`${T}.adminLocked.body`)}
            {current.adminDisabledReason ? ` ${t(`${T}.adminLocked.reason`, { reason: current.adminDisabledReason })}` : ""}
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="rounded-2xl border border-border bg-card p-5" data-testid="tracking-privacy">
        <div className="mb-2 flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-primary" />
          <h3 className="font-semibold">{t(`${T}.privacy.title`)}</h3>
        </div>
        <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
          {(["ids", "noPersonal", "scope", "advancedMatching"] as const).map((k) => (
            <li key={k}>{t(`${T}.privacy.${k}`)}</li>
          ))}
        </ul>
      </div>

      {loading && !current ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          {t("common.loading")}
        </div>
      ) : null}

      {serverError ? (
        <Alert variant="destructive" data-testid="tracking-error">
          <AlertDescription>{serverError}</AlertDescription>
        </Alert>
      ) : null}

      <form onSubmit={formik.handleSubmit} className="space-y-6" noValidate>
        {/* Locked until the saved settings arrive: loading them resets the form and would wipe typing. */}
        <fieldset disabled={!current} className="min-w-0 space-y-6" data-testid="tracking-fields">
        <div className="grid gap-6 lg:grid-cols-2">
          {providerCard(
            <FaFacebook className="h-4 w-4 text-primary" />,
            t(`${T}.providers.meta`),
            on && Boolean(current?.metaPixelId),
            <>
              {idField("metaPixelId", `${T}.fields.metaPixelId`, "123456789012345", `${T}.hints.metaPixelId`)}
              {tokenField("metaCapiToken", Boolean(current?.metaCapiTokenConfigured), current?.metaCapiTokenLast4 ?? null, removeMetaToken, setRemoveMetaToken)}
              {testBlock("meta", Boolean(current?.metaPixelId && current.metaCapiTokenConfigured))}
            </>,
            "tracking-card-meta",
          )}
          {providerCard(
            <FaTiktok className="h-4 w-4" />,
            t(`${T}.providers.tiktok`),
            on && Boolean(current?.tiktokPixelId),
            <>
              {idField("tiktokPixelId", `${T}.fields.tiktokPixelId`, "C4ABCDEFGHIJ1234567", `${T}.hints.tiktokPixelId`)}
              {tokenField("tiktokAccessToken", Boolean(current?.tiktokAccessTokenConfigured), current?.tiktokAccessTokenLast4 ?? null, removeTiktokToken, setRemoveTiktokToken)}
              {testBlock("tiktok", Boolean(current?.tiktokPixelId && current.tiktokAccessTokenConfigured))}
            </>,
            "tracking-card-tiktok",
          )}
          {providerCard(
            <BarChart3 className="h-4 w-4 text-primary" />,
            t(`${T}.providers.ga4`),
            on && Boolean(current?.ga4MeasurementId),
            idField("ga4MeasurementId", `${T}.fields.ga4MeasurementId`, "G-ABC123XYZ", `${T}.hints.ga4MeasurementId`),
            "tracking-card-ga4",
          )}
          {providerCard(
            <FaGoogle className="h-4 w-4 text-primary" />,
            t(`${T}.providers.googleAds`),
            on && Boolean(current?.googleAdsConversionId),
            <>
              {idField("googleAdsConversionId", `${T}.fields.googleAdsConversionId`, "AW-123456789", `${T}.hints.googleAdsConversionId`)}
              {idField("googleAdsConversionLabel", `${T}.fields.googleAdsConversionLabel`, "AbCdEf123", `${T}.hints.googleAdsConversionLabel`)}
            </>,
            "tracking-card-google-ads",
          )}
        </div>

        <div className="sticky bottom-3 z-10 flex flex-col gap-3 rounded-2xl border border-border bg-card/95 p-4 shadow-lg backdrop-blur sm:flex-row sm:items-center sm:justify-between">
          <p className="flex items-center gap-2 text-xs text-muted-foreground" data-testid="tracking-server-stats">
            <Target className="h-4 w-4 shrink-0" />
            {t(`${T}.serverStats`, {
              sent: current?.serverStats.sent ?? 0,
              failed: current?.serverStats.failed ?? 0,
            })}
          </p>
          <Button type="submit" disabled={saving || !current || (!formik.dirty && !removeMetaToken && !removeTiktokToken)} data-testid="tracking-save">
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
            {t(`${T}.save`)}
          </Button>
        </div>
        </fieldset>
      </form>

      {isAdmin && current ? (
        <section className="rounded-2xl border border-destructive/30 bg-destructive/5 p-5 space-y-3" data-testid="tracking-admin-panel">
          <h3 className="flex items-center gap-2 font-semibold">
            <Lock className="h-4 w-4 text-destructive" />
            {t(`${T}.admin.title`)}
          </h3>
          <p className="text-sm text-muted-foreground">{t(`${T}.admin.body`)}</p>
          {!current.adminDisabled ? (
            <Input
              value={lockReason}
              onChange={(e) => setLockReason(e.target.value)}
              placeholder={t(`${T}.admin.reasonPlaceholder`)}
              maxLength={255}
              data-testid="tracking-admin-reason"
            />
          ) : null}
          <Button
            type="button"
            variant={current.adminDisabled ? "secondary" : "destructive"}
            disabled={saving}
            onClick={() =>
              void dispatch(setEventTrackingAdminLock({ eventId, disabled: !current.adminDisabled, reason: lockReason.trim() || null })).then(
                (r) => {
                  if (setEventTrackingAdminLock.fulfilled.match(r)) setLockReason("");
                },
              )
            }
            data-testid="tracking-admin-toggle"
          >
            {current.adminDisabled ? t(`${T}.admin.unlock`) : t(`${T}.admin.lock`)}
          </Button>
        </section>
      ) : null}
    </div>
  );
}
