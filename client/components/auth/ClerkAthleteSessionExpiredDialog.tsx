import { useCallback } from "react";
import { useAuth } from "@clerk/clerk-react";
import { useAppDispatch } from "@/store/hooks";
import { resumeClerkAthleteSession } from "@/utils/clerkAthleteSync";
import AthleteSessionExpiredDialog from "@/components/auth/AthleteSessionExpiredDialog";

/** Clerk variant: an active Clerk session silently re-issues the Triboo token first. */
export default function ClerkAthleteSessionExpiredDialog() {
  const dispatch = useAppDispatch();
  const { isLoaded, isSignedIn, getToken } = useAuth();
  const silentResume = useCallback(async () => {
    if (!isLoaded || !isSignedIn) return false;
    const resumed = await resumeClerkAthleteSession({ dispatch, getToken });
    return resumed.ok;
  }, [dispatch, getToken, isLoaded, isSignedIn]);
  return <AthleteSessionExpiredDialog silentResume={silentResume} />;
}
