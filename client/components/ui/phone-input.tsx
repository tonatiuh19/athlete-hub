import * as React from "react";
import PhoneNumberInput, {
  getCountryCallingCode,
  parsePhoneNumber,
  type Country,
} from "react-phone-number-input";
import flags from "react-phone-number-input/flags";
import esLabels from "react-phone-number-input/locale/es.json";
import enLabels from "react-phone-number-input/locale/en.json";
import { ChevronDown } from "lucide-react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

/** Countries pinned to the top of the picker (most Triboo athletes / organizers). */
const PINNED_COUNTRIES: Country[] = ["MX", "US", "CA", "ES", "CO", "AR", "GT"];

/**
 * Normalize a stored phone (E.164 or legacy free text like "81 1234 5678") to E.164.
 * Unparseable legacy values return undefined; the form keeps the raw value until edited.
 */
export function toE164Phone(
  value: string | null | undefined,
  defaultCountry: Country = "MX",
): string | undefined {
  const raw = (value ?? "").trim();
  if (!raw) return undefined;
  try {
    return parsePhoneNumber(raw, defaultCountry)?.number ?? undefined;
  } catch {
    return undefined;
  }
}

interface CountrySelectProps {
  value?: Country;
  onChange: (value?: Country) => void;
  options: { value?: Country; label: string; divider?: boolean }[];
  disabled?: boolean;
  readOnly?: boolean;
  "aria-label"?: string;
}

/** Flag + dialing code button; native <select> on top keeps it accessible and mobile-friendly. */
function CountrySelect({
  value,
  onChange,
  options,
  disabled,
  readOnly,
  "aria-label": ariaLabel,
}: CountrySelectProps) {
  const Flag = value ? flags[value] : undefined;
  return (
    <div className="relative flex shrink-0 items-center gap-1.5 border-r border-input pl-3 pr-2 text-sm">
      {Flag ? (
        <span className="block h-3.5 w-5 overflow-hidden rounded-[2px] shadow-sm">
          <Flag title={value ?? ""} />
        </span>
      ) : null}
      <span className="tabular-nums text-foreground">
        {value ? `+${getCountryCallingCode(value)}` : "+"}
      </span>
      <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
      <select
        className="absolute inset-0 cursor-pointer opacity-0 disabled:cursor-not-allowed"
        value={value ?? "ZZ"}
        aria-label={ariaLabel}
        disabled={disabled || readOnly}
        onChange={(e) =>
          onChange(
            e.target.value === "ZZ" ? undefined : (e.target.value as Country),
          )
        }
      >
        {options.map((opt, i) =>
          opt.divider ? (
            <option key={`divider-${i}`} disabled value="">
              ──────────
            </option>
          ) : (
            <option key={opt.value ?? "ZZ"} value={opt.value ?? "ZZ"}>
              {opt.label}
            </option>
          ),
        )}
      </select>
    </div>
  );
}

const BareInput = React.forwardRef<
  HTMLInputElement,
  React.ComponentProps<"input">
>(({ className, ...props }, ref) => (
  <input
    ref={ref}
    className={cn(
      "h-full min-w-0 flex-1 bg-transparent px-3 text-base outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed md:text-sm",
      className,
    )}
    {...props}
  />
));
BareInput.displayName = "BareInput";

export interface PhoneInputProps {
  id?: string;
  name?: string;
  /** Stored value — E.164 (`+528112345678`) or empty. Legacy free text is normalized for display. */
  value: string | null | undefined;
  /** Emits E.164, or "" when cleared. */
  onChange: (value: string) => void;
  onBlur?: React.FocusEventHandler<HTMLInputElement>;
  defaultCountry?: Country;
  placeholder?: string;
  disabled?: boolean;
  invalid?: boolean;
  className?: string;
  "aria-describedby"?: string;
}

/**
 * Phone field with a country flag picker (Mexico +52 by default).
 * Values are stored as E.164 so phones compare and dial consistently.
 */
export function PhoneInput({
  id,
  name,
  value,
  onChange,
  onBlur,
  defaultCountry = "MX",
  placeholder,
  disabled,
  invalid,
  className,
  "aria-describedby": ariaDescribedBy,
}: PhoneInputProps) {
  const { t, i18n } = useTranslation();
  const labels = i18n.language?.startsWith("en") ? enLabels : esLabels;
  const normalized = React.useMemo(
    () => toE164Phone(value, defaultCountry),
    [value, defaultCountry],
  );

  return (
    <PhoneNumberInput
      id={id}
      name={name}
      value={normalized}
      onChange={(next) => onChange(next ?? "")}
      onBlur={onBlur}
      defaultCountry={defaultCountry}
      labels={labels}
      flags={flags}
      countryOptionsOrder={[...PINNED_COUNTRIES, "|", "..."]}
      countrySelectComponent={CountrySelect}
      countrySelectProps={{ "aria-label": t("common.phoneCountry") }}
      inputComponent={BareInput}
      placeholder={placeholder}
      disabled={disabled}
      aria-invalid={invalid || undefined}
      aria-describedby={ariaDescribedBy}
      autoComplete="tel"
      className={cn(
        "flex h-10 w-full items-stretch overflow-hidden rounded-md border border-input bg-background ring-offset-background",
        "focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2",
        disabled && "opacity-50",
        invalid && "border-destructive focus-within:ring-destructive/30",
        className,
      )}
    />
  );
}
