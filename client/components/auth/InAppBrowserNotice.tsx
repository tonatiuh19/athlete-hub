import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, Copy, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { isIosDevice } from "@/utils/inAppBrowser";

/**
 * Replaces the social sign-in buttons inside Instagram/Facebook/WhatsApp webviews, where
 * Google refuses OAuth. Points athletes to the email code (always works) or a real browser.
 */
export default function InAppBrowserNotice() {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const ios = isIosDevice();

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div
      role="note"
      className="rounded-xl border border-primary/30 bg-primary/5 p-4 text-left animate-in fade-in slide-in-from-top-1 duration-300"
    >
      <div className="flex items-start gap-3">
        <ExternalLink className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
        <div className="space-y-1.5">
          <p className="text-sm font-semibold text-foreground">{t("auth.inAppBrowser.title")}</p>
          <p className="text-xs text-muted-foreground">{t("auth.inAppBrowser.useEmail")}</p>
          <p className="text-xs text-muted-foreground">
            {ios ? t("auth.inAppBrowser.howIos") : t("auth.inAppBrowser.howAndroid")}
          </p>
        </div>
      </div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="mt-3 w-full gap-2"
        onClick={() => void copyLink()}
      >
        {copied ? <Check className="h-4 w-4 text-accent" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
        {copied ? t("auth.inAppBrowser.copied") : t("auth.inAppBrowser.copyLink")}
      </Button>
    </div>
  );
}
