import { useEffect, useMemo } from "react";
import { buildPlaceResolveKey, resolvePlaceCoordinates } from "@/store/slices/geoSlice";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { isValidLatLngPair, parseCoord } from "@/lib/leafletSetup";

export interface EventPlaceInput {
  city?: string | null;
  state?: string | null;
  country?: string | null;
  locationName?: string | null;
  lat?: number | string | null;
  lng?: number | string | null;
}

/**
 * Event coordinates for maps: saved lat/lng when present, otherwise geocoded from the
 * venue/city (cached in the geo slice, shared by the mini map and the full-screen map).
 */
export function useEventPlace(input: EventPlaceInput) {
  const dispatch = useAppDispatch();
  const { city, state, country = "MX", locationName, lat, lng } = input;
  const resolveInput = useMemo(
    () => ({ city, state, country, name: locationName, lat, lng }),
    [city, state, country, locationName, lat, lng],
  );
  const placeKey = buildPlaceResolveKey(resolveInput);
  const place = useAppSelector((s) => s.geo.placeByKey[placeKey]);
  const loading = useAppSelector((s) => Boolean(s.geo.loadingPlaceKeys[placeKey]));

  const hasDirectCoords = useMemo(() => {
    const la = parseCoord(lat);
    const ln = parseCoord(lng);
    return la != null && ln != null && isValidLatLngPair(la, ln);
  }, [lat, lng]);
  const canResolve = hasDirectCoords || Boolean(city?.trim() || locationName?.trim());

  useEffect(() => {
    if (!canResolve) return;
    if (place !== undefined || loading) return;
    void dispatch(resolvePlaceCoordinates(resolveInput));
  }, [canResolve, place, loading, dispatch, resolveInput]);

  return { place, loading: loading || (canResolve && place === undefined), canResolve };
}
