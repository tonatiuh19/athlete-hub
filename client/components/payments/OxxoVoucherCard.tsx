import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Ban,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Loader2,
  RotateCw,
} from "lucide-react";
import { formatOxxoReference, oxxoBarcodeWidths } from "@shared/oxxoVoucher";
import { Button } from "@/components/ui/button";
import { toast } from "@/hooks/use-toast";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { fetchOxxoVoucher } from "@/store/slices/oxxoVoucherSlice";
import { formatMoneyCents } from "@/utils/eventFormat";
import { getNumberLocale } from "@/utils/dateLocale";

/** Scanners need pure black on white with a quiet zone, whatever the app theme. */
function OxxoBarcode({ widths, label }: { widths: number[]; label: string }) {
  const quiet = 10;
  const units = widths.reduce((a, b) => a + b, 0) + quiet * 2;
  // Whole pixels per module: on a 1x monitor fractional bars get rounded unevenly and stop scanning.
  const widthPx = units * Math.max(1, Math.round(440 / units));
  let x = quiet;
  const bars: Array<{ x: number; w: number }> = [];
  widths.forEach((w, i) => {
    if (i % 2 === 0) bars.push({ x, w });
    x += w;
  });
  return (
    <svg
      role="img"
      aria-label={label}
      data-testid="oxxo-barcode"
      viewBox={`0 0 ${units} 40`}
      width={widthPx}
      preserveAspectRatio="none"
      shapeRendering="crispEdges"
      className="mx-auto block h-24 max-w-full print:h-[2cm] print:w-[8.8cm]"
    >
      <rect width="100%" height="100%" fill="#fff" />
      {bars.map((b) => (
        <rect key={b.x} x={b.x} width={b.w} height="40" fill="#000" />
      ))}
    </svg>
  );
}

interface Props {
  paymentPublicUuid: string;
  /** Stripe's voucher, offered when ours can't load. */
  fallbackUrl?: string | null;
}

/** The voucher itself: event name, amount, barcode, steps and the event's own contact. */
export default function OxxoVoucherCard({
  paymentPublicUuid,
  fallbackUrl,
}: Props) {
  const { t, i18n } = useTranslation();
  const dispatch = useAppDispatch();
  const { id, data, loading, error } = useAppSelector((s) => s.oxxoVoucher);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    void dispatch(fetchOxxoVoucher({ paymentPublicUuid }));
  }, [dispatch, paymentPublicUuid]);

  const stripeLink = (url: string) => (
    <Button asChild variant="outline" size="sm">
      <a href={url} target="_blank" rel="noopener noreferrer">
        <ExternalLink className="mr-2 h-4 w-4" />
        {t("oxxoVoucher.openBackup")}
      </a>
    </Button>
  );

  const voucher = id === paymentPublicUuid ? data : null;
  if (!voucher) {
    if (error && !loading) {
      return (
        <div
          role="alert"
          className="space-y-3 rounded-2xl border border-border bg-card p-6 text-center"
        >
          <p className="text-sm text-muted-foreground">
            {t(`oxxoVoucher.error.${error}`)}
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            {error === "failed" ? (
              <Button
                size="sm"
                onClick={() =>
                  void dispatch(fetchOxxoVoucher({ paymentPublicUuid }))
                }
              >
                <RotateCw className="mr-2 h-4 w-4" />
                {t("oxxoVoucher.retry")}
              </Button>
            ) : null}
            {fallbackUrl ? stripeLink(fallbackUrl) : null}
          </div>
        </div>
      );
    }
    return (
      <div className="flex justify-center rounded-2xl border border-border bg-card p-10">
        <Loader2
          className="h-6 w-6 animate-spin text-primary"
          aria-label={t("common.loading")}
        />
      </div>
    );
  }

  const amount = `$${formatMoneyCents(voucher.amountCents, getNumberLocale(i18n.language))} MXN`;
  const widths = voucher.reference
    ? oxxoBarcodeWidths(voucher.reference)
    : null;
  const contact = (
    <p className="text-xs text-muted-foreground">
      {t("oxxoVoucher.help")}{" "}
      <a
        className="font-medium [overflow-wrap:anywhere] text-primary underline"
        href={`mailto:${voucher.supportEmail}`}
      >
        {voucher.supportEmail}
      </a>
    </p>
  );

  if (voucher.status !== "open") {
    const paid = voucher.status === "paid";
    const Icon = paid ? CheckCircle2 : Ban;
    return (
      <section
        data-testid="oxxo-voucher"
        data-status={voucher.status}
        className="space-y-3 rounded-2xl border border-border bg-card p-6 text-center animate-slide-up"
      >
        <Icon
          className={`mx-auto h-10 w-10 ${paid ? "text-success" : "text-destructive"}`}
        />
        <h2 className="text-lg font-bold">
          {t(`oxxoVoucher.status.${voucher.status}.title`)}
        </h2>
        <p className="text-sm font-medium">{voucher.eventTitle}</p>
        <p className="text-sm text-muted-foreground">
          {t(`oxxoVoucher.status.${voucher.status}.body`)}
        </p>
        {contact}
      </section>
    );
  }

  // OXXO vouchers always expire on Mexico City time, wherever the runner or the race is.
  const expires = new Intl.DateTimeFormat(i18n.language, {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "America/Mexico_City",
  }).format(new Date(voucher.expiresAt!));

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(voucher.reference!);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast({ title: t("oxxoVoucher.copyFailed"), variant: "destructive" });
    }
  };

  return (
    <section
      data-testid="oxxo-voucher"
      data-status="open"
      className="overflow-hidden rounded-2xl border border-border bg-card text-card-foreground shadow-sm animate-slide-up print:animate-none print:border-0 print:shadow-none"
    >
      <header className="flex items-start justify-between gap-4 border-b border-border p-4 sm:p-6">
        <div className="min-w-0">
          <h2 className="text-balance text-lg font-bold leading-tight sm:text-xl">
            {voucher.eventTitle}
          </h2>
          {voucher.concept ? (
            <p className="mt-1 text-sm text-muted-foreground">
              {voucher.concept}
            </p>
          ) : null}
        </div>
        <img
          src="/brand/oxxo.svg"
          alt="OXXO"
          className="h-8 w-auto shrink-0 sm:h-10"
        />
      </header>
      <div className="space-y-5 p-4 sm:p-6">
        <div>
          <p
            className="text-3xl font-extrabold tabular-nums"
            data-testid="oxxo-amount"
          >
            {amount}
          </p>
          <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
            <Clock className="h-4 w-4 shrink-0" />
            {t("oxxoVoucher.expires", { date: expires })}
          </p>
        </div>
        {widths ? (
          <div className="rounded-xl border border-border bg-[#fff] px-1 py-4 text-center text-[#000]">
            <OxxoBarcode
              widths={widths}
              label={t("oxxoVoucher.barcodeLabel", {
                reference: voucher.reference,
              })}
            />
            <p
              className="mt-2 font-mono text-sm tracking-wide"
              data-testid="oxxo-reference"
            >
              {formatOxxoReference(voucher.reference!)}
            </p>
          </div>
        ) : voucher.hostedUrl ? (
          <div className="rounded-xl border border-border p-4 text-center">
            {stripeLink(voucher.hostedUrl)}
          </div>
        ) : null}
        {widths ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-full print:hidden"
            onClick={() => void copy()}
          >
            <Copy className="mr-2 h-4 w-4" />
            {t(copied ? "oxxoVoucher.copied" : "oxxoVoucher.copy")}
          </Button>
        ) : null}
        <div>
          <h3 className="text-sm font-semibold">
            {t("oxxoVoucher.stepsTitle")}
          </h3>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
            {["scan", "cash", "receipt", "email"].map((k) => (
              <li key={k}>{t(`oxxoVoucher.steps.${k}`)}</li>
            ))}
          </ol>
        </div>
        {contact}
      </div>
    </section>
  );
}
