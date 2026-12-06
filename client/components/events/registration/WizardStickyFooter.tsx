import { createContext, useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";
import { REGISTRATION_WIZARD_FOOTER_CLASS } from "@/utils/registrationWizardDialog";

/**
 * DOM node at the bottom of the wizard shell (outside the scrolling body).
 * Wizards provide it; steps render their action bar into it.
 */
export const WizardFooterSlotContext = createContext<HTMLElement | null>(null);

interface WizardStickyFooterProps {
  children: ReactNode;
  /** Off for contexts outside the wizard (e.g. staff preview sheets). */
  sticky?: boolean;
  className?: string;
}

/**
 * Bottom action bar for registration wizard steps (Atrás + primary CTA).
 * Portals into the shell's footer slot so it is always pinned to the bottom
 * of the dialog / phone screen, even when a step's content is short.
 * Submit buttons must use the `form` attribute (they leave the <form> DOM).
 */
export default function WizardStickyFooter({
  children,
  sticky = true,
  className,
}: WizardStickyFooterProps) {
  const slot = useContext(WizardFooterSlotContext);

  if (sticky && slot) {
    return createPortal(
      <div className={cn(REGISTRATION_WIZARD_FOOTER_CLASS, className)}>{children}</div>,
      slot,
    );
  }

  return <div className={cn("flex gap-2 pt-2", className)}>{children}</div>;
}
