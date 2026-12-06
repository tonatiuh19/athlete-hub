import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { fetchFilterCities } from "@/store/slices/marketplaceSlice";
import { findNearestFilterCity } from "@/utils/nearestFilterCity";

/** "Cerca de mí": geolocate, pick the nearest city with events and open /events on the map. */
export function useNearMeNavigate(): { goNearMe: () => void; locating: boolean } {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const cities = useAppSelector((s) => s.marketplace.cities);
  const [locating, setLocating] = useState(false);

  useEffect(() => {
    if (cities.length === 0) dispatch(fetchFilterCities());
  }, [cities.length, dispatch]);

  const goNearMe = useCallback(() => {
    if (!("geolocation" in navigator)) {
      toast.error(t("home.hero.nearMeUnavailable"));
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const nearest = findNearestFilterCity(cities, pos.coords.latitude, pos.coords.longitude);
        navigate(nearest ? `/events?geoCityId=${nearest.id}&view=map` : "/events?view=map");
      },
      () => {
        setLocating(false);
        toast.error(t("home.hero.nearMeDenied"));
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 600_000 },
    );
  }, [cities, navigate, t]);

  return { goNearMe, locating };
}
