import { ChevronLeft } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface WizardBackButtonProps {
  onClick: () => void;
  disabled?: boolean;
  className?: string;
}

/** Outline "Atrás" button shared by registration wizard steps. */
export default function WizardBackButton({
  onClick,
  disabled = false,
  className,
}: WizardBackButtonProps) {
  const { t } = useTranslation();
  return (
    <Button
      type="button"
      variant="outline"
      onClick={onClick}
      disabled={disabled}
      className={cn("gap-1", className)}
    >
      <ChevronLeft className="w-4 h-4" />
      {t("registrationWizard.back")}
    </Button>
  );
}
