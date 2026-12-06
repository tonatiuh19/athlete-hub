import { MapContainer, Marker } from "react-leaflet";
import { MapPin } from "lucide-react";
import { useTranslation } from "react-i18next";
import "leaflet/dist/leaflet.css";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import BasemapTileLayer from "@/components/maps/BasemapTileLayer";
import { MapInvalidateSize } from "@/components/maps/LeafletMapHelpers";
import EventLocationDirections from "@/components/events/EventLocationDirections";
import { getEventPinIcon } from "@/lib/leafletSetup";
import { useEventPlace, type EventPlaceInput } from "@/hooks/useEventPlace";

export interface EventLocationMapDialogProps extends EventPlaceInput {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Organizer address lines — the only address shown (never the geocoder's label). */
  primary: string;
  secondary?: string | null;
  sportSlug?: string;
  sportName?: string;
}

/** Full-screen, fully interactive event map with directions (opened from the pin / "Ampliar"). */
export default function EventLocationMapDialog({
  open,
  onOpenChange,
  primary,
  secondary,
  sportSlug,
  sportName,
  ...placeInput
}: EventLocationMapDialogProps) {
  const { t } = useTranslation();
  const { place } = useEventPlace(placeInput);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[100dvh] max-h-[100dvh] w-full max-w-none flex-col gap-0 overflow-hidden rounded-none p-0 sm:h-[min(88dvh,760px)] sm:w-[min(calc(100vw-2rem),1000px)] sm:rounded-2xl">
        <DialogHeader className="shrink-0 space-y-1 border-b border-border px-4 py-3 pr-12 text-left sm:px-6">
          <DialogTitle className="flex items-start gap-2 text-base">
            <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <span className="min-w-0 break-words">{primary}</span>
          </DialogTitle>
          {secondary ? (
            <DialogDescription className="pl-6 text-xs">{secondary}</DialogDescription>
          ) : (
            <DialogDescription className="sr-only">{t("eventDetail.mapLocation")}</DialogDescription>
          )}
        </DialogHeader>
        <div className="relative min-h-0 flex-1">
          {open && place ? (
            <MapContainer
              center={[place.lat, place.lng]}
              zoom={15}
              scrollWheelZoom
              className="events-leaflet-map z-0 h-full w-full"
              style={{ height: "100%", width: "100%" }}
            >
              <BasemapTileLayer traceLabel="event-location-full" />
              <MapInvalidateSize />
              <Marker
                position={[place.lat, place.lng]}
                icon={getEventPinIcon({ selected: true, sportSlug, sportName })}
              />
            </MapContainer>
          ) : (
            <div className="h-full w-full animate-pulse bg-muted/50" aria-hidden />
          )}
        </div>
        {place ? (
          <div className="shrink-0 border-t border-border p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6">
            <EventLocationDirections lat={place.lat} lng={place.lng} className="sm:max-w-md" />
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
