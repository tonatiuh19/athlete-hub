import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

const SUCCESS = "bg-success/15 text-success border-success/30";
const INFO = "bg-primary/15 text-primary border-primary/30";
const DANGER = "bg-destructive/15 text-destructive border-destructive/30";
const NEUTRAL = "bg-muted text-muted-foreground border-border";

/** Semantic tokens only — `accent` is red in this theme, so success uses `success`. */
const STATUS_STYLES: Record<string, string> = {
  published: INFO,
  confirmed: SUCCESS,
  succeeded: SUCCESS,
  active: SUCCESS,
  completed: SUCCESS,
  verified: SUCCESS,
  draft: NEUTRAL,
  archived: NEUTRAL,
  expired: NEUTRAL,
  inactive: NEUTRAL,
  pending_approval: INFO,
  pending: INFO,
  pending_payment: INFO,
  processing: INFO,
  waiting: INFO,
  offered: INFO,
  invited: INFO,
  cancelled: DANGER,
  failed: DANGER,
  rejected: DANGER,
  suspended: DANGER,
  refunded: NEUTRAL,
  partially_refunded: NEUTRAL,
  transferred: NEUTRAL,
};

interface StaffStatusBadgeProps {
  status: string;
  className?: string;
}

export default function StaffStatusBadge({ status, className }: StaffStatusBadgeProps) {
  const { t } = useTranslation();
  const key = status.toLowerCase();
  const label = t(`staffPortal.status.${key}`, {
    defaultValue: status.replace(/_/g, " "),
  });
  return (
    <Badge
      variant="outline"
      className={cn(
        "font-medium first-letter:uppercase",
        STATUS_STYLES[key] ?? "bg-muted/50 text-muted-foreground",
        className,
      )}
    >
      {label}
    </Badge>
  );
}
