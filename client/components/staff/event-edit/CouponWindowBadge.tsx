import { CalendarClock, CalendarX2, Clock } from "lucide-react";
import { cn } from "@/lib/utils";
import { couponWindowStatus, formatCouponDate } from "@/utils/couponWindow";

/** "Expires 31 Dec, 23:59" / "Expired" / "Starts …" pill for coupons and coupon batches. */
export default function CouponWindowBadge({
  validFrom,
  validUntil,
  timeZone,
  locale,
  t,
}: {
  validFrom: string | null | undefined;
  validUntil: string | null | undefined;
  timeZone: string;
  locale: string;
  t: (key: string, opts?: Record<string, unknown>) => string;
}) {
  const status = couponWindowStatus(validFrom, validUntil);
  if (status === "always") return null;
  const label =
    status === "expired"
      ? t("staffPortal.eventEdit.couponExpired", { date: formatCouponDate(validUntil, timeZone, locale) })
      : status === "scheduled"
        ? t("staffPortal.eventEdit.couponStarts", { date: formatCouponDate(validFrom, timeZone, locale) })
        : t("staffPortal.eventEdit.couponExpires", { date: formatCouponDate(validUntil, timeZone, locale) });
  const Icon = status === "expired" ? CalendarX2 : status === "scheduled" ? CalendarClock : Clock;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium",
        status === "expired" && "border-destructive/40 bg-destructive/10 text-destructive",
        status === "expiringSoon" && "border-primary/40 bg-primary/10 text-primary",
        (status === "active" || status === "scheduled") && "border-border bg-muted/40 text-muted-foreground",
      )}
    >
      <Icon className="h-3 w-3" />
      {label}
    </span>
  );
}
