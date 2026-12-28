/** Triboo's own OXXO voucher (replaces Stripe's hosted one, which shows the account holder's name). */

/** open: pay it · paid · expired · replaced: a newer checkout took over, must not be paid. */
export type OxxoVoucherStatus = "open" | "paid" | "expired" | "replaced";

export interface OxxoVoucher {
  status: OxxoVoucherStatus;
  eventTitle: string;
  eventSlug: string;
  /** What is being bought, e.g. "6K · Preventa". */
  concept: string | null;
  supportEmail: string;
  amountCents: number;
  /** Only while it can be paid. */
  reference: string | null;
  /** ISO. */
  expiresAt: string | null;
  /** Stripe's voucher: backup when ours cannot draw the barcode. */
  hostedUrl: string | null;
}

// Code 128 symbol widths (bar, space, bar, space, bar, space); index = symbol value.
const CODE128 =
  "212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131".split(
    " ",
  );
const START_C = "211232";
const START_C_VALUE = 105;
const STOP = "2331112";

/**
 * Code 128 set C, the symbology OXXO scans (same bars Stripe prints). Returns alternating bar /
 * space widths in modules, starting with a bar; null when the reference can't be encoded, so the
 * UI falls back to Stripe's voucher rather than printing a wrong barcode.
 */
export function oxxoBarcodeWidths(reference: string): number[] | null {
  if (!/^(\d{2})+$/.test(reference)) return null;
  const values = reference.match(/\d{2}/g)!.map(Number);
  const check =
    values.reduce((sum, v, i) => sum + v * (i + 1), START_C_VALUE) % 103;
  return (START_C + [...values, check].map((v) => CODE128[v]).join("") + STOP)
    .split("")
    .map(Number);
}

/** "9101552294123293" → "9101 5522 9412 3293" */
export function formatOxxoReference(reference: string): string {
  return reference.replace(/(\d{4})(?=\d)/g, "$1 ");
}
