import * as Yup from "yup";
import { isPossiblePhoneNumber } from "react-phone-number-input";

/**
 * Optional phone stored as E.164 (from `PhoneInput`). Legacy free-text values that were
 * never edited (no leading "+") are left alone so old profiles can still be saved.
 */
export function optionalPhoneSchema(invalidMessage: string) {
  return Yup.string()
    .trim()
    .max(20, invalidMessage)
    .test(
      "phone-possible",
      invalidMessage,
      (value) => !value || !value.startsWith("+") || isPossiblePhoneNumber(value),
    );
}
