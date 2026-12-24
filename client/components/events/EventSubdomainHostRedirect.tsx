import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Loader2 } from "lucide-react";
import { useAppDispatch } from "@/store/hooks";
import { resolveEventBySubdomain } from "@/store/slices/marketplaceSlice";
import { getCanonicalSiteOrigin } from "@/lib/siteMeta";
import { parseEventSubdomainFromHost } from "@shared/eventSubdomain";
import { classifyVisit, VISIT_SOURCE_PARAM } from "@shared/eventVisits";

/** Keeps where the visitor came from: after the redirect the browser only reports this host. */
function searchWithSource(search: string): string {
  const q = new URLSearchParams(search);
  if (q.has("utm_source")) return search;
  q.set(VISIT_SOURCE_PARAM, classifyVisit({ search, referrer: document.referrer, host: window.location.host }).source);
  return `?${q.toString()}`;
}

/**
 * On `{subdomain}.triboosport.com` (or `*.localhost` in dev), send visitors to
 * the canonical apex path `/events/{slug}` (product: path stays SEO canonical).
 */
export default function EventSubdomainHostRedirect() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const [phase, setPhase] = useState<"idle" | "resolving" | "failed">("idle");
  const [failReason, setFailReason] = useState<"not_live" | "not_found">(
    "not_found",
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const host = window.location.hostname;
    const subdomain = parseEventSubdomainFromHost(host);
    if (!subdomain) return;

    const path = window.location.pathname || "/";
    // Never bootstrap vanity hosts for API traffic
    if (path.startsWith("/api")) return;

    const apex = getCanonicalSiteOrigin();
    const search = window.location.search || "";
    const hash = window.location.hash || "";

    // Already on an event path — still jump to apex so cookies/OG stay there
    if (path.startsWith("/events/")) {
      window.location.replace(`${apex}${path}${searchWithSource(search)}${hash}`);
      return;
    }

    // Staff / athlete portal / auth on vanity → apex same path
    if (
      path.startsWith("/staff") ||
      path.startsWith("/portal") ||
      path.startsWith("/login") ||
      path.startsWith("/sign-in") ||
      path.startsWith("/sign-up")
    ) {
      window.location.replace(`${apex}${path}${search}${hash}`);
      return;
    }

    let cancelled = false;
    setPhase("resolving");
    void dispatch(resolveEventBySubdomain(subdomain)).then((result) => {
      if (cancelled) return;
      if (resolveEventBySubdomain.fulfilled.match(result)) {
        const target =
          result.payload.canonical_path || `/events/${result.payload.slug}`;
        window.location.replace(`${apex}${target}${searchWithSource(search)}${hash}`);
        return;
      }
      const code =
        resolveEventBySubdomain.rejected.match(result) &&
        result.payload &&
        typeof result.payload === "object" &&
        "code" in result.payload &&
        result.payload.code === "not_live"
          ? "not_live"
          : "not_found";
      setFailReason(code);
      setPhase("failed");
      // Soft fallback: unpublished / unknown vanity → apex home
      window.setTimeout(() => {
        if (!cancelled) {
          window.location.replace(`${apex}/`);
        }
      }, 2200);
    });

    return () => {
      cancelled = true;
    };
  }, [dispatch]);

  if (phase === "idle") return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex flex-col items-center justify-center gap-3 bg-background px-6 text-center"
      role="status"
      aria-live="polite"
    >
      {phase === "resolving" ? (
        <>
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
          <p className="text-sm text-muted-foreground">
            {t("eventDetail.vanity.redirecting")}
          </p>
        </>
      ) : (
        <p className="text-sm text-muted-foreground max-w-sm">
          {t(
            failReason === "not_live"
              ? "eventDetail.vanity.notLive"
              : "eventDetail.vanity.notFound",
          )}
        </p>
      )}
    </div>
  );
}
