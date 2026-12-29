import { useState, type ReactNode } from "react";
import { X, type LucideIcon } from "lucide-react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";
import { useIsMobile } from "@/hooks/use-mobile";
import { Button } from "@/components/ui/button";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

interface PickerShellProps {
  id?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Text on the field: the formatted value or the placeholder. */
  label: string;
  hasValue: boolean;
  onClear?: () => void;
  icon?: LucideIcon;
  disabled?: boolean;
  invalid?: boolean;
  triggerClassName?: string;
  title: string;
  subtitle?: string;
  headerAction?: ReactNode;
  children: ReactNode;
}

/** Field + panel shared by the date, date-time and month pickers: bottom sheet on phones, popover from md. */
export default function PickerShell({
  id,
  open,
  onOpenChange,
  label,
  hasValue,
  onClear,
  icon: Icon,
  disabled = false,
  invalid = false,
  triggerClassName,
  title,
  subtitle,
  headerAction,
  children,
}: PickerShellProps) {
  const { t } = useTranslation();
  const isMobile = useIsMobile();
  // On phones the clear button sits in the sheet's reach too; both do the same.
  const canClear = Boolean(onClear) && hasValue && !disabled;

  const triggerButton = (
    <button
      id={id}
      type="button"
      disabled={disabled}
      aria-invalid={invalid || undefined}
      className={cn(
        "flex h-11 w-full items-center rounded-xl border border-input bg-card/80 px-3 text-left text-sm transition-colors touch-manipulation",
        "hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30",
        "disabled:pointer-events-none disabled:opacity-50",
        invalid && "border-destructive focus-visible:ring-destructive/30",
        !hasValue && "text-muted-foreground",
        triggerClassName,
        Icon && "pl-10",
        canClear && "pr-11",
      )}
    >
      <span className="min-w-0 flex-1 truncate">{label}</span>
    </button>
  );

  const field = (trigger: ReactNode) => (
    <div className="relative w-full">
      {trigger}
      {Icon ? (
        <Icon className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
      ) : null}
      {canClear ? (
        <button
          type="button"
          aria-label={t("common.datePicker.clear")}
          className="absolute right-1 top-1/2 inline-flex size-9 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground touch-manipulation hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
          onClick={onClear}
        >
          <X className="size-4" aria-hidden />
        </button>
      ) : null}
    </div>
  );

  const body = (
    <>
      <div className="min-h-0 overflow-y-auto overscroll-contain">{children}</div>
      {canClear ? (
        <div className="shrink-0 border-t border-border/50 p-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-11 w-full touch-manipulation text-muted-foreground md:h-8"
            onClick={() => {
              onClear?.();
              onOpenChange(false);
            }}
          >
            {t("common.datePicker.clear")}
          </Button>
        </div>
      ) : null}
    </>
  );

  const heading = "flex shrink-0 flex-row items-center justify-between gap-2 border-b border-border/50 px-4 py-3 text-left md:px-3 md:py-2.5";

  if (isMobile) {
    return (
      <Drawer open={open} onOpenChange={onOpenChange} shouldScaleBackground={false}>
        {field(<DrawerTrigger asChild>{triggerButton}</DrawerTrigger>)}
        <DrawerContent className="max-h-[92dvh] border-border/60 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <DrawerHeader className={heading}>
            <div className="min-w-0">
              <DrawerTitle className="text-base">{title}</DrawerTitle>
              <DrawerDescription className={subtitle ? "mt-1 truncate" : "sr-only"}>
                {subtitle ?? label}
              </DrawerDescription>
            </div>
            {headerAction}
          </DrawerHeader>
          {body}
        </DrawerContent>
      </Drawer>
    );
  }

  return (
    // modal: inside a dialog, the dialog's scroll lock would otherwise block the wheel in the panel.
    <Popover open={open} onOpenChange={onOpenChange} modal>
      {field(<PopoverTrigger asChild>{triggerButton}</PopoverTrigger>)}
      <PopoverContent
        aria-label={title}
        className="flex max-h-[var(--radix-popover-content-available-height)] w-80 max-w-[calc(100vw-1.5rem)] flex-col overflow-hidden border-border/60 bg-card p-0 shadow-xl"
        align="start"
        sideOffset={6}
        collisionPadding={12}
      >
        <div className={heading}>
          <div className="min-w-0">
            <p className="text-sm font-semibold">{title}</p>
            {subtitle ? <p className="truncate text-xs text-muted-foreground">{subtitle}</p> : null}
          </div>
          {headerAction}
        </div>
        {body}
      </PopoverContent>
    </Popover>
  );
}

/** Open state that reports blur once when the panel closes (Formik `touched`). */
export function usePickerOpen(onBlur?: () => void) {
  const [open, setOpen] = useState(false);
  const onOpenChange = (next: boolean) => {
    setOpen(next);
    if (!next) onBlur?.();
  };
  return { open, onOpenChange };
}
