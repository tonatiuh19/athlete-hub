import { useCallback, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router-dom";
import { LogIn, ShieldAlert } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { toast } from "@/hooks/use-toast";
import { ATHLETE_SESSION_EXPIRED_EVENT, resetAthleteSessionExpiredPending } from "@/lib/api";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  athleteSessionExpired,
  clearAthleteSessionExpired,
} from "@/store/slices/athleteAuthSlice";
import { logger } from "@/utils/logger";

/** Silent re-auth may run at most once per minute — a second 401 means it can't help. */
const SILENT_RESUME_COOLDOWN_MS = 60_000;

export type SilentResume = () => Promise<boolean>;

interface Props {
  /** Clerk-backed silent re-auth (only when Clerk is enabled). */
  silentResume?: SilentResume;
}

/**
 * Handles an athlete 401 mid-flow without a hard redirect: first try a silent Clerk
 * re-auth (with a loop guard), else open a modal that keeps the page and returns the
 * athlete to the same URL after signing in.
 */
export default function AthleteSessionExpiredDialog({ silentResume }: Props) {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const open = useAppSelector((s) => s.athleteAuth.sessionExpired);
  const lastSilentAt = useRef(0);
  const handling = useRef(false);

  const onExpired = useCallback(async () => {
    if (handling.current) return;
    handling.current = true;
    try {
      const now = Date.now();
      if (silentResume && now - lastSilentAt.current > SILENT_RESUME_COOLDOWN_MS) {
        lastSilentAt.current = now;
        try {
          if (await silentResume()) {
            toast({ title: t("auth.sessionExpired.restored") });
            return;
          }
        } catch (err) {
          logger.warn("[session] silent resume failed", err);
        }
      }
      dispatch(athleteSessionExpired());
    } finally {
      handling.current = false;
    }
  }, [dispatch, silentResume, t]);

  useEffect(() => {
    const handler = () => void onExpired();
    window.addEventListener(ATHLETE_SESSION_EXPIRED_EVENT, handler);
    return () => window.removeEventListener(ATHLETE_SESSION_EXPIRED_EVENT, handler);
  }, [onExpired]);

  const signIn = () => {
    resetAthleteSessionExpiredPending();
    dispatch(clearAthleteSessionExpired());
    const from = `${location.pathname}${location.search}`;
    navigate(`/login?returnTo=${encodeURIComponent(from)}`, { state: { from } });
  };

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          resetAthleteSessionExpiredPending();
          dispatch(clearAthleteSessionExpired());
        }
      }}
    >
      <AlertDialogContent className="max-w-md">
        <AlertDialogHeader>
          <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 sm:mx-0">
            <ShieldAlert className="h-6 w-6 text-primary" aria-hidden />
          </div>
          <AlertDialogTitle>{t("auth.sessionExpired.title")}</AlertDialogTitle>
          <AlertDialogDescription>{t("auth.sessionExpired.description")}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t("auth.sessionExpired.later")}</AlertDialogCancel>
          <AlertDialogAction onClick={signIn} className="gap-2">
            <LogIn className="h-4 w-4" aria-hidden />
            {t("auth.sessionExpired.signIn")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
