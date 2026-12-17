import axios, { type AxiosRequestHeaders } from "axios";
import { normalizeLocale, LOCALE_HTML_LANG } from "@shared/i18n";
import i18n from "@/i18n";

const api = axios.create({
  baseURL: "/api",
  // Prevent infinite staff/athlete hydrate spinners when the API hangs.
  timeout: 25_000,
});

const ATHLETE_TOKEN_KEY = "athlete_hub_athlete_token";
const STAFF_TOKEN_KEY = "athlete_hub_staff_token";
const STAFF_ROLE_KEY = "athlete_hub_staff_role";

/** Clear persisted staff auth (token + role). */
export function clearStaffSession() {
  setStaffToken(null);
  localStorage.removeItem(STAFF_ROLE_KEY);
}

/**
 * Only wipe staff session on auth failures — not on wrong-realm 401s
 * (e.g. admin JWT hitting /organizer/*), which previously logged admins out.
 */
export function shouldClearStaffSessionOn401(
  url: string,
  errorMessage: unknown,
  errorCode?: unknown,
): boolean {
  const msg = typeof errorMessage === "string" ? errorMessage : "";
  const code = typeof errorCode === "string" ? errorCode : "";
  const isHydrate =
    url.includes("/auth/admin/me") || url.includes("/auth/organizer/me");
  const sessionExpired =
    code === "session_expired" ||
    /^session expired$/i.test(msg) ||
    /^sesión expirada$/i.test(msg);
  return isHydrate || sessionExpired;
}

/**
 * Set once a signed-in athlete's token was rejected (the expired-session modal is handling it);
 * cleared by the next sign-in. Later 401s of the same page must not hard-redirect over the modal.
 */
let athleteSessionExpiredPending = false;

/** The expired-session modal was resolved (signed in again or dismissed). */
export function resetAthleteSessionExpiredPending() {
  athleteSessionExpiredPending = false;
}

export function getAthleteToken() {
  return localStorage.getItem(ATHLETE_TOKEN_KEY);
}
export function setAthleteToken(t: string | null) {
  if (t) {
    localStorage.setItem(ATHLETE_TOKEN_KEY, t);
    athleteSessionExpiredPending = false;
  } else localStorage.removeItem(ATHLETE_TOKEN_KEY);
}

export function getStaffToken() {
  return localStorage.getItem(STAFF_TOKEN_KEY);
}
export function setStaffToken(t: string | null) {
  if (t) localStorage.setItem(STAFF_TOKEN_KEY, t);
  else localStorage.removeItem(STAFF_TOKEN_KEY);
}

/** Force axios to attach the athlete JWT (never staff) for portal / checkout calls */
export const athleteAuthHeaders = { "X-Auth-Realm": "athlete" } as const;

/** Force axios to attach the staff JWT for console / admin / organizer calls */
export const staffAuthHeaders = { "X-Auth-Realm": "staff" } as const;

function isStaffRoute(url: string) {
  return (
    url.startsWith("/admin") ||
    url.startsWith("/organizer") ||
    url.startsWith("/auth/admin") ||
    url.startsWith("/auth/organizer") ||
    url.startsWith("/auth/staff")
  );
}

api.interceptors.request.use((config) => {
  const url = config.url || "";
  const realm = config.headers?.["X-Auth-Realm"];
  let token: string | null;
  if (realm === "staff") {
    token = getStaffToken();
  } else if (realm === "athlete") {
    token = getAthleteToken();
  } else {
    token = isStaffRoute(url) ? getStaffToken() : getAthleteToken();
  }
  if (token) {
    if (!config.headers) config.headers = {} as AxiosRequestHeaders;
    config.headers.Authorization = `Bearer ${token}`;
  }
  // The language the user is currently seeing (already resolved from account/device/browser).
  const locale = normalizeLocale(i18n.language);
  if (!config.headers) config.headers = {} as AxiosRequestHeaders;
  config.headers["Accept-Language"] = LOCALE_HTML_LANG[locale];
  return config;
});

/** Window event fired when an athlete request is rejected with 401 mid-session. */
export const ATHLETE_SESSION_EXPIRED_EVENT = "triboo:athlete-session-expired";

api.interceptors.response.use(
  (res) => res,
  (err) => {
    // Organization suspended / archived by an admin: sign the team out with an explanation.
    const blockedCode = err?.response?.data?.code;
    if (
      err?.response?.status === 403 &&
      (blockedCode === "organizer_suspended" || blockedCode === "organizer_archived")
    ) {
      clearStaffSession();
      if (typeof window !== "undefined" && !window.location.pathname.startsWith("/staff/login")) {
        window.location.href = `/staff/login?blocked=${blockedCode}`;
      }
      return Promise.reject(err);
    }
    if (err?.response?.status === 401) {
      const url: string = err?.config?.url || "";
      const realm = err?.config?.headers?.["X-Auth-Realm"];
      const staffContext = realm === "staff" || (!realm && isStaffRoute(url));
      if (staffContext) {
        const errorMessage = err?.response?.data?.error;
        const errorCode = err?.response?.data?.code;
        if (shouldClearStaffSessionOn401(url, errorMessage, errorCode)) {
          clearStaffSession();
          if (!window.location.pathname.startsWith("/staff/login")) {
            window.location.href = "/staff/login";
          }
        }
      } else {
        // Judge by what this request carried, not by storage: a page fires several calls at
        // once and the first 401 already cleared the token for the others.
        const sentAuth = String(
          err?.config?.headers?.Authorization || err?.config?.headers?.authorization || "",
        );
        const sentAthleteToken = Boolean(sentAuth);
        const currentToken = getAthleteToken();
        if (sentAthleteToken && currentToken && sentAuth !== `Bearer ${currentToken}`) {
          // Stale 401 for a token that was already replaced (silent Clerk re-auth or a new
          // sign-in finished meanwhile): the current session is fine — don't expire it.
          return Promise.reject(err);
        }
        const hadAthleteToken = sentAthleteToken || athleteSessionExpiredPending;
        setAthleteToken(null);
        const path = window.location.pathname;
        const onAuthFlow = path.startsWith("/login") || path.startsWith("/sso-callback");
        // Event pages are public: a guest never gets redirected there, but a signed-in
        // athlete whose token expires mid-checkout gets the modal (keeps the wizard state).
        const onPublicAuthFlow = onAuthFlow || path.startsWith("/events");
        if (!onAuthFlow && hadAthleteToken) {
          athleteSessionExpiredPending = true;
          // No hard redirect: that threw away in-progress forms and could loop with an
          // active Clerk session. AthleteSessionExpiredDialog takes over from here.
          window.dispatchEvent(
            new CustomEvent(ATHLETE_SESSION_EXPIRED_EVENT, { detail: { url } }),
          );
        } else if (!onPublicAuthFlow) {
          window.location.href = "/login";
        }
      }
    }
    return Promise.reject(err);
  },
);

export default api;

export const clerkPublishableKey =
  import.meta.env.VITE_CLERK_PUBLISHABLE_KEY ||
  import.meta.env.CLERK_PUBLISHABLE_KEY ||
  "";
export const isClerkEnabled = Boolean(clerkPublishableKey);
