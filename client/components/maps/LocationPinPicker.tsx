import { useEffect, useMemo, useRef, type MutableRefObject } from "react";
import L from "leaflet";
import { MapContainer, Marker, useMap, useMapEvents } from "react-leaflet";
import { MapPin } from "lucide-react";
import { useTranslation } from "react-i18next";
import "leaflet/dist/leaflet.css";

import BasemapTileLayer from "@/components/maps/BasemapTileLayer";
import { MapInvalidateSize } from "@/components/maps/LeafletMapHelpers";
import { MEXICO_CENTER } from "@/lib/leafletSetup";
import { cn } from "@/lib/utils";

const PIN_ICON = L.divIcon({
  className: "",
  // Teardrop: rotated square whose sharp corner (≈20px below center) marks the spot.
  html: '<div class="h-7 w-7 rotate-45 rounded-full rounded-br-none border-2 border-background bg-primary shadow-lg"></div>',
  iconSize: [28, 28],
  iconAnchor: [14, 34],
});

function ClickToPlace({ onPick }: { onPick: (lat: number, lng: number) => void }) {
  useMapEvents({ click: (e) => onPick(e.latlng.lat, e.latlng.lng) });
  return null;
}

/**
 * Follows programmatic coordinate changes (e.g. picking a new city, whose coordinates can
 * land a render after the city id) until the user taps or drags — then the view is theirs.
 */
function Recenter({
  center,
  zoom,
  followRef,
}: {
  center: [number, number];
  zoom: number;
  followRef: MutableRefObject<boolean>;
}) {
  const map = useMap();
  const [lat, lng] = center;
  useEffect(() => {
    if (!followRef.current) return;
    map.setView([lat, lng], zoom, { animate: true });
  }, [map, lat, lng, zoom, followRef]);
  return null;
}

export interface LocationPinPickerProps {
  lat: number | null;
  lng: number | null;
  onChange: (lat: number, lng: number) => void;
  /** Re-center trigger, e.g. the selected catalog city id. */
  focusKey?: string | number | null;
  height?: number;
  className?: string;
}

/**
 * Small map to place / fine-tune the event location pin: tap the map or drag the pin.
 * Shared by the event creation wizard and the event editor location section.
 */
export default function LocationPinPicker({
  lat,
  lng,
  onChange,
  focusKey,
  height = 220,
  className,
}: LocationPinPickerProps) {
  const { t } = useTranslation();
  const hasPin = lat != null && lng != null;
  const center = useMemo<[number, number]>(
    () => (hasPin ? [lat!, lng!] : MEXICO_CENTER),
    [hasPin, lat, lng],
  );
  // Follow the coordinates on mount and after a new city is picked; stop once the user acts.
  // (Reset during render: child effects run before this component's, so an effect would be late.)
  const followRef = useRef(true);
  const lastFocusKey = useRef(focusKey);
  if (lastFocusKey.current !== focusKey) {
    lastFocusKey.current = focusKey;
    followRef.current = true;
  }
  const pick = (nextLat: number, nextLng: number) => {
    followRef.current = false;
    onChange(nextLat, nextLng);
  };

  return (
    <div className={cn("space-y-1.5", className)}>
      <div
        className="relative overflow-hidden rounded-xl border border-border"
        style={{ height }}
      >
        <MapContainer
          center={center}
          zoom={hasPin ? 14 : 5}
          scrollWheelZoom={false}
          className="z-[1] h-full w-full"
        >
          <BasemapTileLayer traceLabel="location-pin" />
          <MapInvalidateSize />
          <Recenter center={center} zoom={hasPin ? 14 : 5} followRef={followRef} />
          <ClickToPlace onPick={pick} />
          {hasPin ? (
            <Marker
              position={[lat!, lng!]}
              draggable
              icon={PIN_ICON}
              eventHandlers={{
                dragend: (e) => {
                  const ll = (e.target as L.Marker).getLatLng();
                  pick(ll.lat, ll.lng);
                },
              }}
            />
          ) : null}
        </MapContainer>
      </div>
      <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
        <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
        {hasPin ? t("common.locationPin.hintAdjust") : t("common.locationPin.hintPlace")}
      </p>
    </div>
  );
}
