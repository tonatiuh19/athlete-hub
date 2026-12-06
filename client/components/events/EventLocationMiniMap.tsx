import { useEffect, useState } from "react";
import { MapContainer, Marker, useMap } from "react-leaflet";
import { Maximize2, Navigation } from "lucide-react";
import { useTranslation } from "react-i18next";
import "leaflet/dist/leaflet.css";
import { getEventPinIcon } from "@/lib/leafletSetup";
import BasemapTileLayer from "@/components/maps/BasemapTileLayer";
import { MapInvalidateSize } from "@/components/maps/LeafletMapHelpers";
import EventLocationDirections from "@/components/events/EventLocationDirections";
import { useEventPlace } from "@/hooks/useEventPlace";
import { cn } from "@/lib/utils";

interface EventLocationMiniMapProps {
  city?: string | null;
  state?: string | null;
  country?: string | null;
  locationName?: string | null;
  lat?: number | string | null;
  lng?: number | string | null;
  sportSlug?: string;
  sportName?: string;
  className?: string;
  height?: number;
  /** Opens the full-screen map. Omit (e.g. staff preview) to hide "Ampliar". */
  onExpand?: () => void;
  /** Hide Google Maps / Waze buttons (compact previews). */
  hideDirections?: boolean;
}

function Recenter({ lat, lng, zoom }: { lat: number; lng: number; zoom: number }) {
  const map = useMap();
  useEffect(() => {
    map.setView([lat, lng], zoom, { animate: false });
  }, [map, lat, lng, zoom]);
  return null;
}

/**
 * "Cómo llegar" card: the map + directions. The address itself is shown once, in the event
 * header row — this card never repeats it (the geocoder label often differed and confused).
 */
export default function EventLocationMiniMap({
  city,
  state,
  country = "MX",
  locationName,
  lat,
  lng,
  sportSlug,
  sportName,
  className,
  height = 180,
  onExpand,
  hideDirections = false,
}: EventLocationMiniMapProps) {
  const { t } = useTranslation();
  const [mounted, setMounted] = useState(false);
  const { place, loading, canResolve } = useEventPlace({
    city,
    state,
    country,
    locationName,
    lat,
    lng,
  });

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!canResolve) return null;

  const header = (
    <div className="flex items-center justify-between gap-2 px-4 pt-3.5 pb-2.5">
      <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
        <Navigation className="h-3.5 w-3.5 text-primary" />
        {t("eventDetail.howToGetThere")}
      </p>
      {onExpand && place ? (
        <button
          type="button"
          onClick={onExpand}
          className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
        >
          <Maximize2 className="h-3.5 w-3.5" />
          {t("eventDetail.expandMap")}
        </button>
      ) : null}
    </div>
  );

  if (!mounted || loading) {
    return (
      <div className={cn("overflow-hidden rounded-2xl border border-border bg-card", className)}>
        {header}
        <div className="mx-4 mb-4 animate-pulse rounded-xl bg-muted/60" style={{ height }} aria-hidden />
      </div>
    );
  }

  if (!place) return null;

  const pinIcon = getEventPinIcon({ selected: true, sportSlug, sportName });

  return (
    <div className={cn("overflow-hidden rounded-2xl border border-border bg-card shadow-sm", className)}>
      {header}
      <div className="px-4">
        <div className="group relative overflow-hidden rounded-xl border border-border" style={{ height }}>
          <MapContainer
            center={[place.lat, place.lng]}
            zoom={14}
            scrollWheelZoom={false}
            dragging
            touchZoom
            doubleClickZoom={false}
            boxZoom={false}
            keyboard={false}
            zoomControl={false}
            className="events-leaflet-map z-0 h-full w-full"
            style={{ height, width: "100%" }}
          >
            <BasemapTileLayer traceLabel="event-detail-location" />
            <MapInvalidateSize />
            <Recenter lat={place.lat} lng={place.lng} zoom={14} />
            <Marker position={[place.lat, place.lng]} icon={pinIcon} />
          </MapContainer>
          {onExpand ? (
            <button
              type="button"
              onClick={onExpand}
              aria-label={t("eventDetail.expandMap")}
              className="absolute right-2 top-2 z-[500] inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-background/90 text-foreground shadow-sm backdrop-blur transition-colors hover:text-primary"
            >
              <Maximize2 className="h-4 w-4" />
            </button>
          ) : null}
        </div>
      </div>
      {hideDirections ? (
        <div className="h-4" />
      ) : (
        <EventLocationDirections lat={place.lat} lng={place.lng} className="p-4 pt-3" />
      )}
    </div>
  );
}
