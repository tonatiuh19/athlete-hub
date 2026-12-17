/**
 * Social apps' embedded browsers (Instagram, Facebook, WhatsApp, TikTok…). Google blocks
 * OAuth inside them (`disallowed_useragent`), leaving athletes on a dead-end error page.
 */
const IN_APP_UA =
  /FBAN|FBAV|FB_IAB|FBIOS|Instagram|WhatsApp|Line\/|TikTok|musical_ly|Bytedance|Snapchat|Twitter|LinkedInApp|Pinterest|\bwv\)/i;

export function isInAppBrowser(userAgent?: string): boolean {
  const ua =
    userAgent ?? (typeof navigator !== "undefined" ? navigator.userAgent || "" : "");
  return IN_APP_UA.test(ua);
}

export function isIosDevice(userAgent?: string): boolean {
  const ua =
    userAgent ?? (typeof navigator !== "undefined" ? navigator.userAgent || "" : "");
  return /iPhone|iPad|iPod/i.test(ua);
}
