import { useEffect } from "react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { fetchAthleteMe } from "@/store/slices/athleteAuthSlice";

/**
 * Registration wizards need the athlete profile (date of birth, gender) to pick
 * waivers and eligible categories. A signed-in visitor can land on a page that
 * never loads it (e.g. /events/sim/:token) — fetch it while `active`.
 * Returns true once the profile is available for the current token.
 */
export function useEnsureAthleteProfile(active: boolean): boolean {
  const dispatch = useAppDispatch();
  const { token, user, loading } = useAppSelector((s) => s.athleteAuth);

  useEffect(() => {
    if (active && token && !user && !loading) void dispatch(fetchAthleteMe());
  }, [active, token, user, loading, dispatch]);

  return Boolean(token && user);
}
