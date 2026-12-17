import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock,
  Loader2,
  Mail,
  Megaphone,
  Reply,
  Send,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import DOMPurify from "dompurify";
import MetaHelmet from "@/components/MetaHelmet";
import RichHtmlEditor from "@/components/blog/RichHtmlEditor";
import { useEventConsoleRequired } from "@/components/staff/event-console/EventConsoleContext";
import EventConsoleSectionHeader from "@/components/staff/event-console/EventConsoleSectionHeader";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Progress } from "@/components/ui/progress";
import { Checkbox } from "@/components/ui/checkbox";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { daysUntilEvent } from "@/utils/eventOverview";
import { detectMarketingSignals } from "@shared/eventBroadcastSend";
import DateTimePickerField from "@/components/ui/datetime-picker-field";
import { useEnsureStaffEventDetail } from "@/hooks/useEnsureStaffEventDetail";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  cancelEventBroadcast,
  continueEventBroadcast,
  createEventBroadcast,
  fetchEventBroadcastAudience,
  fetchEventBroadcastHistory,
  fetchEventBroadcastTemplates,
  previewEventBroadcast,
} from "@/store/slices/staffPortalSlice";
import type {
  EventBroadcastRow,
  EventBroadcastSendMode,
  EventBroadcastTemplateKey,
  StaffRole,
} from "@shared/api";
import { cn } from "@/lib/utils";

function statusBadgeVariant(
  status: EventBroadcastRow["status"],
): "default" | "secondary" | "destructive" | "outline" {
  switch (status) {
    case "sent":
      return "default";
    case "scheduled":
    case "sending":
      return "secondary";
    case "failed":
      return "destructive";
    default:
      return "outline";
  }
}

export default function EventConsoleComunicacion() {
  const { t, i18n } = useTranslation();
  const dispatch = useAppDispatch();
  const { eventId } = useEventConsoleRequired();
  const { role } = useAppSelector((s) => s.staffAuth);
  const staffRole: StaffRole = role === "admin" ? "admin" : "organizer";
  const { event } = useEnsureStaffEventDetail(eventId);

  const {
    eventBroadcasts,
    loadingEventBroadcasts,
    eventBroadcastAudience,
    loadingEventBroadcastAudience,
    eventBroadcastTemplates,
    loadingEventBroadcastTemplates,
    sendingEventBroadcast,
    eventBroadcastSendError,
    lastEventBroadcastSend,
    previewingEventBroadcast,
    eventBroadcastPreviewHtml,
    eventBroadcastPreviewFrom,
  } = useAppSelector((s) => s.staffPortal);

  const [templateKey, setTemplateKey] = useState<string>("");
  const [subject, setSubject] = useState("");
  const [preheader, setPreheader] = useState("");
  const [title, setTitle] = useState("");
  const [contentHtml, setContentHtml] = useState("");
  const [sendMode, setSendMode] = useState<EventBroadcastSendMode>("now");
  const [scheduledAt, setScheduledAt] = useState("");
  const [acknowledgedWarning, setAcknowledgedWarning] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [notMarketing, setNotMarketing] = useState(false);
  // One key per composed notice: a double click / retry can never send it twice.
  const idempotencyKeyRef = useRef<string>(crypto.randomUUID());

  useEffect(() => {
    dispatch(fetchEventBroadcastHistory({ eventId, role: staffRole }));
    dispatch(fetchEventBroadcastAudience({ eventId, role: staffRole }));
    dispatch(fetchEventBroadcastTemplates({ eventId, role: staffRole }));
  }, [dispatch, eventId, staffRole]);

  const applyTemplate = useCallback(
    (key: EventBroadcastTemplateKey) => {
      const tpl = eventBroadcastTemplates.find((item) => item.key === key);
      if (!tpl) return;
      setTemplateKey(key);
      setSubject(tpl.subject);
      setPreheader(tpl.preheader);
      setTitle(tpl.title);
      setContentHtml(tpl.bodyHtml);
    },
    [eventBroadcastTemplates],
  );

  useEffect(() => {
    if (eventBroadcastTemplates.length > 0 && !templateKey) {
      applyTemplate(eventBroadcastTemplates[0].key);
    }
  }, [eventBroadcastTemplates, templateKey, applyTemplate]);

  useEffect(() => {
    if (!subject || !contentHtml) return;
    const timer = window.setTimeout(() => {
      dispatch(
        previewEventBroadcast({
          eventId,
          role: staffRole,
          subject,
          contentHtml,
          preheader,
          title: title || subject,
        }),
      );
    }, 400);
    return () => window.clearTimeout(timer);
  }, [
    dispatch,
    eventId,
    staffRole,
    subject,
    contentHtml,
    preheader,
    title,
  ]);

  const recipientCount = eventBroadcastAudience?.recipientCount ?? 0;
  const canSend =
    Boolean(subject.trim() && contentHtml.trim()) &&
    recipientCount > 0 &&
    acknowledgedWarning &&
    (sendMode === "now" || Boolean(scheduledAt));

  const marketingSignals = useMemo(
    () => detectMarketingSignals(subject, preheader, contentHtml),
    [subject, preheader, contentHtml],
  );
  const daysToRace = daysUntilEvent(event?.start_date ?? null);
  const raceDayTooEarly =
    templateKey === "race_day_reminder" && daysToRace != null && daysToRace > 3;

  // Large notices go out in chunks: keep asking the server until nothing is pending.
  const activeSend = lastEventBroadcastSend?.broadcast;
  const sendingUuid = activeSend?.status === "sending" ? activeSend.publicUuid : null;
  useEffect(() => {
    if (!sendingUuid) return;
    const timer = window.setTimeout(() => {
      void dispatch(continueEventBroadcast({ eventId, role: staffRole, publicUuid: sendingUuid }));
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [dispatch, eventId, staffRole, sendingUuid, activeSend?.sentCount, activeSend?.failedCount]);

  const previewSrcDoc = useMemo(() => {
    if (!eventBroadcastPreviewHtml) return "";
    return DOMPurify.sanitize(eventBroadcastPreviewHtml, {
      WHOLE_DOCUMENT: true,
      ADD_ATTR: ["target"],
    });
  }, [eventBroadcastPreviewHtml]);

  const handleSend = async () => {
    if (!canSend || !notMarketing) return;
    const result = await dispatch(
      createEventBroadcast({
        eventId,
        role: staffRole,
        subject: subject.trim(),
        contentHtml: contentHtml.trim(),
        preheader: preheader.trim() || subject.trim(),
        title: (title || subject).trim(),
        templateKey: (templateKey as EventBroadcastTemplateKey) || null,
        sendMode,
        scheduledAt:
          sendMode === "scheduled" && scheduledAt ? new Date(scheduledAt).toISOString() : null,
        idempotencyKey: idempotencyKeyRef.current,
        notMarketingConfirmed: true,
      }),
    );
    setConfirmOpen(false);
    if (createEventBroadcast.fulfilled.match(result)) {
      if (result.payload.broadcast.status === "failed") return;
      idempotencyKeyRef.current = crypto.randomUUID();
      setAcknowledgedWarning(false);
      setNotMarketing(false);
      dispatch(fetchEventBroadcastAudience({ eventId, role: staffRole }));
    }
  };

  const localeDate = (iso: string | null) => {
    if (!iso) return "—";
    return new Intl.DateTimeFormat(i18n.language, {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(iso));
  };

  return (
    <div className="space-y-6 animate-slide-up min-w-0">
      <MetaHelmet title={t("staffPortal.eventConsole.comunicacion.title")} />
      <EventConsoleSectionHeader
        title={t("staffPortal.eventConsole.comunicacion.title")}
        subdomain={event?.subdomain}
        subdomainLive={
          event?.status === "published" || event?.status === "completed"
        }
      />

      <div className="rounded-2xl border border-primary/25 bg-gradient-to-br from-primary/10 via-card to-card p-5 md:p-6">
        <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
          <div className="space-y-2 min-w-0">
            <div className="inline-flex items-center gap-2 text-primary">
              <Sparkles className="h-4 w-4" />
              <span className="text-xs font-bold uppercase tracking-wider">
                {t("staffPortal.eventConsole.comunicacion.heroBadge")}
              </span>
            </div>
            <h2 className="text-lg font-bold text-foreground">
              {t("staffPortal.eventConsole.comunicacion.heroTitle", {
                organizer: event?.organizer_name ?? t("staffPortal.eventConsole.comunicacion.you"),
              })}
            </h2>
            <p className="text-sm text-muted-foreground max-w-2xl">
              {t("staffPortal.eventConsole.comunicacion.heroBody")}
            </p>
          </div>
          <Badge variant="secondary" className="shrink-0 gap-1.5 self-start">
            <Mail className="h-3.5 w-3.5" />
            {loadingEventBroadcastAudience
              ? t("common.loading")
              : t("staffPortal.eventConsole.comunicacion.recipientCount", {
                  count: recipientCount,
                })}
          </Badge>
        </div>
      </div>

      <div className="rounded-2xl border border-border bg-card p-5" data-testid="broadcast-guidelines">
        <div className="mb-3 flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-primary" />
          <h3 className="font-semibold">{t("staffPortal.eventConsole.comunicacion.rules.title")}</h3>
        </div>
        <p className="mb-4 text-sm text-muted-foreground">{t("staffPortal.eventConsole.comunicacion.rules.body")}</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-xl bg-success/10 p-3">
            <p className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-success">
              <CheckCircle2 className="h-4 w-4" />
              {t("staffPortal.eventConsole.comunicacion.rules.okTitle")}
            </p>
            <ul className="list-disc space-y-1 pl-5 text-sm">
              {(["schedule", "kits", "weather", "route", "safety"] as const).map((k) => (
                <li key={k}>{t(`staffPortal.eventConsole.comunicacion.rules.ok.${k}`)}</li>
              ))}
            </ul>
          </div>
          <div className="rounded-xl bg-destructive/10 p-3">
            <p className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-destructive">
              <Ban className="h-4 w-4" />
              {t("staffPortal.eventConsole.comunicacion.rules.noTitle")}
            </p>
            <ul className="list-disc space-y-1 pl-5 text-sm">
              {(["discounts", "otherEvents", "sponsors", "products", "surveys"] as const).map((k) => (
                <li key={k}>{t(`staffPortal.eventConsole.comunicacion.rules.no.${k}`)}</li>
              ))}
            </ul>
          </div>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">{t("staffPortal.eventConsole.comunicacion.rules.why")}</p>
      </div>

      <Alert variant="destructive" className="border-destructive/40 bg-destructive/5">
        <AlertTriangle className="h-4 w-4" />
        <AlertTitle>{t("staffPortal.eventConsole.comunicacion.warningTitle")}</AlertTitle>
        <AlertDescription className="space-y-3">
          <p>{t("staffPortal.eventConsole.comunicacion.warningBody")}</p>
          <label className="flex items-start gap-2 text-sm cursor-pointer">
            <input
              type="checkbox"
              className="mt-1"
              checked={acknowledgedWarning}
              onChange={(e) => setAcknowledgedWarning(e.target.checked)}
            />
            <span>{t("staffPortal.eventConsole.comunicacion.warningAck")}</span>
          </label>
        </AlertDescription>
      </Alert>

      <div className="grid gap-6 lg:grid-cols-2 min-w-0">
        <div className="card-sport p-4 md:p-5 space-y-4 min-w-0">
          <div className="space-y-2">
            <Label>{t("staffPortal.eventConsole.comunicacion.template")}</Label>
            <Select
              value={templateKey}
              onValueChange={(v) => applyTemplate(v as EventBroadcastTemplateKey)}
              disabled={loadingEventBroadcastTemplates}
            >
              <SelectTrigger>
                <SelectValue placeholder={t("staffPortal.eventConsole.comunicacion.template")} />
              </SelectTrigger>
              <SelectContent>
                {eventBroadcastTemplates.map((tpl) => (
                  <SelectItem key={tpl.key} value={tpl.key}>
                    {t(`staffPortal.eventConsole.comunicacion.templates.${tpl.key}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="broadcast-subject">
              {t("staffPortal.eventConsole.comunicacion.subject")}
            </Label>
            <Input
              id="broadcast-subject"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              maxLength={500}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="broadcast-preheader">
              {t("staffPortal.eventConsole.comunicacion.preheader")}
            </Label>
            <Input
              id="broadcast-preheader"
              value={preheader}
              onChange={(e) => setPreheader(e.target.value)}
            />
          </div>

          <div className="space-y-2">
            <Label>{t("staffPortal.eventConsole.comunicacion.body")}</Label>
            <RichHtmlEditor
              value={contentHtml}
              onChange={setContentHtml}
              placeholder={t("staffPortal.eventConsole.comunicacion.bodyPlaceholder")}
              className="min-h-[220px]"
            />
          </div>

          {marketingSignals.length > 0 ? (
            <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm" data-testid="broadcast-marketing-warning">
              <p className="flex items-center gap-1.5 font-semibold text-destructive">
                <AlertTriangle className="h-4 w-4" />
                {t("staffPortal.eventConsole.comunicacion.marketing.title")}
              </p>
              <ul className="mt-1 list-disc pl-5 text-foreground">
                {marketingSignals.map((k) => (
                  <li key={k}>{t(`staffPortal.eventConsole.comunicacion.marketing.${k}`)}</li>
                ))}
              </ul>
              <p className="mt-1 text-xs text-muted-foreground">{t("staffPortal.eventConsole.comunicacion.marketing.hint")}</p>
            </div>
          ) : null}
          {raceDayTooEarly ? (
            <div className="rounded-xl border border-primary/30 bg-primary/10 p-3 text-sm" data-testid="broadcast-raceday-warning">
              <p className="flex items-center gap-1.5 font-semibold">
                <Clock className="h-4 w-4 text-primary" />
                {t("staffPortal.eventConsole.comunicacion.raceDayEarly", { count: daysToRace ?? 0 })}
              </p>
            </div>
          ) : null}

          <div className="space-y-1 rounded-xl bg-muted/50 p-3 text-xs" data-testid="broadcast-sender">
            <p className="flex items-center gap-1.5">
              <Mail className="h-3.5 w-3.5 text-muted-foreground" />
              {t("staffPortal.eventConsole.comunicacion.fromLine", {
                from: eventBroadcastAudience?.fromDisplay ?? eventBroadcastPreviewFrom ?? "—",
              })}
            </p>
            <p className="flex items-center gap-1.5">
              <Reply className="h-3.5 w-3.5 text-muted-foreground" />
              {eventBroadcastAudience?.replyTo
                ? t("staffPortal.eventConsole.comunicacion.replyToLine", { email: eventBroadcastAudience.replyTo })
                : t("staffPortal.eventConsole.comunicacion.replyToNone")}
            </p>
            {eventBroadcastAudience && eventBroadcastAudience.unsubscribedCount > 0 ? (
              <p className="text-muted-foreground">
                {t("staffPortal.eventConsole.comunicacion.unsubscribedNote", { count: eventBroadcastAudience.unsubscribedCount })}
              </p>
            ) : null}
          </div>

          <div className="space-y-3 pt-2 border-t border-border">
            <Label>{t("staffPortal.eventConsole.comunicacion.sendMode")}</Label>
            <Tabs
              value={sendMode}
              onValueChange={(v) => setSendMode(v as EventBroadcastSendMode)}
            >
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="now" className="gap-2">
                  <Send className="h-4 w-4" />
                  {t("staffPortal.eventConsole.comunicacion.sendNow")}
                </TabsTrigger>
                <TabsTrigger value="scheduled" className="gap-2">
                  <Clock className="h-4 w-4" />
                  {t("staffPortal.eventConsole.comunicacion.sendScheduled")}
                </TabsTrigger>
              </TabsList>
            </Tabs>
            {sendMode === "scheduled" ? (
              <DateTimePickerField
                value={scheduledAt}
                onChange={setScheduledAt}
                minDate={new Date()}
                minuteStep={15}
                placeholder={t("staffPortal.eventConsole.comunicacion.scheduleAt")}
              />
            ) : null}
            {sendMode === "scheduled" ? (
              <p className="text-xs text-muted-foreground">{t("staffPortal.eventConsole.comunicacion.scheduleNote")}</p>
            ) : null}
          </div>

          {eventBroadcastSendError ? (
            <p className="text-sm text-destructive">{eventBroadcastSendError}</p>
          ) : null}
          {activeSend?.status === "sending" ? (
            <div className="space-y-1.5" data-testid="broadcast-progress">
              <p className="flex items-center gap-1.5 text-sm font-medium">
                <Loader2 className="h-4 w-4 animate-spin" />
                {t("staffPortal.eventConsole.comunicacion.sendingProgress", {
                  sent: activeSend.sentCount,
                  total: activeSend.recipientCount,
                })}
              </p>
              <Progress value={activeSend.recipientCount ? (activeSend.sentCount / activeSend.recipientCount) * 100 : 0} />
              <p className="text-xs text-muted-foreground">{t("staffPortal.eventConsole.comunicacion.sendingKeepOpen")}</p>
            </div>
          ) : activeSend?.status === "sent" ? (
            <p className="text-sm text-success" data-testid="broadcast-sent">
              {t("staffPortal.eventConsole.comunicacion.sendSuccess", { count: activeSend.sentCount })}
              {activeSend.failedCount > 0
                ? ` ${t("staffPortal.eventConsole.comunicacion.sendPartial", { count: activeSend.failedCount })}`
                : ""}
            </p>
          ) : activeSend?.status === "scheduled" ? (
            <p className="text-sm text-success">
              {t("staffPortal.eventConsole.comunicacion.scheduledSuccess", { date: localeDate(activeSend.scheduledAt) })}
            </p>
          ) : activeSend?.status === "failed" ? (
            <p className="text-sm text-destructive">{activeSend.errorMessage ?? t("staffPortal.errors.sendBroadcast")}</p>
          ) : null}

          <Button
            type="button"
            className="w-full gap-2"
            disabled={!canSend || sendingEventBroadcast || Boolean(sendingUuid)}
            onClick={() => setConfirmOpen(true)}
            data-testid="broadcast-open-confirm"
          >
            {sendingEventBroadcast ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Megaphone className="h-4 w-4" />
            )}
            {sendMode === "scheduled"
              ? t("staffPortal.eventConsole.comunicacion.scheduleCta")
              : t("staffPortal.eventConsole.comunicacion.sendCta")}
          </Button>

          <AlertDialog open={confirmOpen} onOpenChange={(o) => { setConfirmOpen(o); if (!o) setNotMarketing(false); }}>
            <AlertDialogContent data-testid="broadcast-confirm">
              <AlertDialogHeader>
                <AlertDialogTitle>{t("staffPortal.eventConsole.comunicacion.confirm.title")}</AlertDialogTitle>
                <AlertDialogDescription asChild>
                  <dl className="space-y-1.5 text-sm">
                    <div className="flex justify-between gap-3"><dt className="text-muted-foreground">{t("staffPortal.eventConsole.comunicacion.confirm.to")}</dt><dd className="text-right font-semibold text-foreground">{t("staffPortal.eventConsole.comunicacion.recipientCount", { count: recipientCount })}</dd></div>
                    <div className="flex justify-between gap-3"><dt className="text-muted-foreground">{t("staffPortal.eventConsole.comunicacion.confirm.subject")}</dt><dd className="truncate text-right text-foreground">{subject}</dd></div>
                    <div className="flex justify-between gap-3"><dt className="text-muted-foreground">{t("staffPortal.eventConsole.comunicacion.confirm.from")}</dt><dd className="truncate text-right text-foreground">{eventBroadcastAudience?.fromDisplay ?? "—"}</dd></div>
                    <div className="flex justify-between gap-3"><dt className="text-muted-foreground">{t("staffPortal.eventConsole.comunicacion.confirm.replyTo")}</dt><dd className="truncate text-right text-foreground">{eventBroadcastAudience?.replyTo ?? "—"}</dd></div>
                    <div className="flex justify-between gap-3"><dt className="text-muted-foreground">{t("staffPortal.eventConsole.comunicacion.confirm.when")}</dt><dd className="text-right text-foreground">{sendMode === "scheduled" && scheduledAt ? localeDate(new Date(scheduledAt).toISOString()) : t("staffPortal.eventConsole.comunicacion.confirm.now")}</dd></div>
                  </dl>
                </AlertDialogDescription>
              </AlertDialogHeader>
              {marketingSignals.length > 0 ? (
                <p className="rounded-lg bg-destructive/10 p-2 text-xs text-destructive">{t("staffPortal.eventConsole.comunicacion.confirm.marketingDetected")}</p>
              ) : null}
              <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-border p-3 text-sm">
                <Checkbox
                  checked={notMarketing}
                  onCheckedChange={(v) => setNotMarketing(v === true)}
                  className="mt-0.5"
                  data-testid="broadcast-not-marketing"
                />
                <span>{t("staffPortal.eventConsole.comunicacion.confirm.notMarketing")}</span>
              </label>
              <p className="text-xs text-muted-foreground">{t("staffPortal.eventConsole.comunicacion.confirm.irreversible")}</p>
              <AlertDialogFooter>
                <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
                <Button
                  type="button"
                  disabled={!notMarketing || sendingEventBroadcast}
                  onClick={() => void handleSend()}
                  className="gap-2"
                  data-testid="broadcast-confirm-send"
                >
                  {sendingEventBroadcast ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                  {sendMode === "scheduled"
                    ? t("staffPortal.eventConsole.comunicacion.scheduleCta")
                    : t("staffPortal.eventConsole.comunicacion.confirm.sendNow", { count: recipientCount })}
                </Button>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>

        <div className="card-sport p-4 md:p-5 space-y-3 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-semibold text-foreground">
              {t("staffPortal.eventConsole.comunicacion.preview")}
            </h3>
            {previewingEventBroadcast ? (
              <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
            ) : null}
          </div>
          {eventBroadcastPreviewFrom ? (
            <p className="text-xs text-muted-foreground truncate">
              {t("staffPortal.eventConsole.comunicacion.fromLine", {
                from: eventBroadcastPreviewFrom,
              })}
            </p>
          ) : null}
          <div
            className={cn(
              "rounded-xl border border-border overflow-hidden bg-background min-h-[360px]",
              !previewSrcDoc && "flex items-center justify-center text-sm text-muted-foreground",
            )}
          >
            {previewSrcDoc ? (
              <iframe
                title={t("staffPortal.eventConsole.comunicacion.preview")}
                srcDoc={previewSrcDoc}
                className="w-full min-h-[480px] border-0 bg-background"
                sandbox=""
              />
            ) : (
              t("staffPortal.eventConsole.comunicacion.previewEmpty")
            )}
          </div>
        </div>
      </div>

      <div className="card-sport p-4 md:p-5 space-y-4">
        <h3 className="font-semibold">
          {t("staffPortal.eventConsole.comunicacion.history")}
        </h3>
        {loadingEventBroadcasts ? (
          <div className="h-24 animate-pulse rounded-xl bg-muted/40" />
        ) : eventBroadcasts.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t("staffPortal.eventConsole.comunicacion.historyEmpty")}
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {eventBroadcasts.map((row) => (
              <li
                key={row.id}
                className="py-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <p className="font-medium truncate">{row.subject}</p>
                  <p className="text-xs text-muted-foreground">
                    {localeDate(row.sentAt ?? row.scheduledAt ?? row.createdAt)}
                    {" · "}
                    {row.status === "sent" || row.status === "sending"
                      ? t("staffPortal.eventConsole.comunicacion.historySent", { sent: row.sentCount, total: row.recipientCount })
                      : t("staffPortal.eventConsole.comunicacion.recipientCount", { count: row.recipientCount })}
                    {row.failedCount > 0
                      ? ` · ${t("staffPortal.eventConsole.comunicacion.historyFailed", { count: row.failedCount })}`
                      : ""}
                    {row.skippedUnsubscribed > 0
                      ? ` · ${t("staffPortal.eventConsole.comunicacion.historyUnsub", { count: row.skippedUnsubscribed })}`
                      : ""}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {row.status === "scheduled" ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      data-testid={`broadcast-cancel-${row.publicUuid}`}
                      onClick={() => {
                        if (window.confirm(t("staffPortal.eventConsole.comunicacion.cancelConfirm"))) {
                          void dispatch(cancelEventBroadcast({ eventId, role: staffRole, publicUuid: row.publicUuid }));
                        }
                      }}
                    >
                      {t("staffPortal.eventConsole.comunicacion.cancelScheduled")}
                    </Button>
                  ) : null}
                  <Badge variant={statusBadgeVariant(row.status)}>
                    {t(`staffPortal.eventConsole.comunicacion.status.${row.status}`)}
                  </Badge>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
