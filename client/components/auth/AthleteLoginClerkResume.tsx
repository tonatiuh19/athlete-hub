import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth, useClerk } from "@clerk/clerk-react";
import { useAppDispatch } from "@/store/hooks";
import { getAthleteToken } from "@/lib/api";
import {
  clearClerkSessionAfterRejectedResume,
  clerkResumeError,
  clerkResumePath,
  resumeClerkAthleteSession,
} from "@/utils/clerkAthleteSync";
import {
  clearAthleteIntentionalLogout,
  shouldSkipClerkAthleteResume,
} from "@/utils/athleteSessionLogout";

interface AthleteLoginClerkResumeProps {
  postLoginPath: string;
}

/** Resume Triboo session when Clerk is already signed in (ClerkLoaded only). */
export default function AthleteLoginClerkResume({
  postLoginPath,
}: AthleteLoginClerkResumeProps) {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const { isLoaded: clerkLoaded, isSignedIn, getToken } = useAuth();
  const clerk = useClerk();
  const clerkResumeAttemptedRef = useRef(false);

  useEffect(() => {
    const intentionalLogout = shouldSkipClerkAthleteResume();
    if (
      !clerkLoaded ||
      !isSignedIn ||
      getAthleteToken() ||
      clerkResumeAttemptedRef.current ||
      intentionalLogout
    ) {
      if (intentionalLogout) {
        clearAthleteIntentionalLogout();
        clerkResumeAttemptedRef.current = true;
      }
      return;
    }
    clerkResumeAttemptedRef.current = true;
    void resumeClerkAthleteSession({ dispatch, getToken }).then((resumed) => {
      if (!resumed.ok) {
        // A Clerk session Triboo can't accept would auto-resume and fail on every visit.
        void clearClerkSessionAfterRejectedResume(clerk, clerkResumeError(resumed) ?? "");
        return;
      }
      const claimToken = new URLSearchParams(location.search).get("claimToken")?.trim();
      navigate(
        claimToken
          ? `/portal/registrations?claimToken=${encodeURIComponent(claimToken)}`
          : (clerkResumePath(resumed) ?? postLoginPath),
        { replace: true },
      );
    });
  }, [clerk, clerkLoaded, dispatch, getToken, isSignedIn, navigate, location.search]);

  return null;
}
