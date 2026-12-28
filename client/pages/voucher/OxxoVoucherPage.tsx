import { Link, useParams } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { useTranslation } from "react-i18next";
import { ArrowLeft, Printer } from "lucide-react";
import OxxoVoucherCard from "@/components/payments/OxxoVoucherCard";
import { Button } from "@/components/ui/button";
import { useAppSelector } from "@/store/hooks";

/** /voucher/:id — reopen, print or save the OXXO voucher (no login: the link is the key). */
export default function OxxoVoucherPage() {
  const { paymentPublicUuid = "" } = useParams<{ paymentPublicUuid: string }>();
  const { t } = useTranslation();
  const voucher = useAppSelector((s) =>
    s.oxxoVoucher.id === paymentPublicUuid ? s.oxxoVoucher.data : null,
  );
  return (
    // Always light, like paper: a dark theme would print white text on white.
    <main
      data-preview-theme="light"
      className="min-h-screen bg-background px-4 py-6 text-foreground sm:py-10 print:min-h-0 print:p-0"
    >
      <Helmet>
        {/* Also the suggested file name when saving as PDF. */}
        <title>{`${t("oxxoVoucher.pageTitle")}${voucher ? ` · ${voucher.eventTitle}` : ""}`}</title>
        <meta name="robots" content="noindex,nofollow" />
        <meta name="referrer" content="no-referrer" />
      </Helmet>
      <div className="mx-auto w-full max-w-lg space-y-4">
        <OxxoVoucherCard paymentPublicUuid={paymentPublicUuid} />
        <div className="flex flex-col gap-2 sm:flex-row print:hidden">
          {voucher?.status === "open" ? (
            <Button className="flex-1" onClick={() => window.print()}>
              <Printer className="mr-2 h-4 w-4" />
              {t("oxxoVoucher.print")}
            </Button>
          ) : null}
          {voucher ? (
            <Button asChild variant="outline" className="flex-1">
              <Link to={`/events/${voucher.eventSlug}`}>
                <ArrowLeft className="mr-2 h-4 w-4" />
                {t("oxxoVoucher.backToEvent")}
              </Link>
            </Button>
          ) : null}
        </div>
      </div>
    </main>
  );
}
