import { Navigation } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { googleMapsDirectionsUrl, wazeDirectionsUrl } from "@/utils/eventDirections";
import { cn } from "@/lib/utils";

/** "Google Maps" / "Waze" buttons — open turn-by-turn directions to the event. */
export default function EventLocationDirections({
  lat,
  lng,
  className,
}: {
  lat: number;
  lng: number;
  className?: string;
}) {
  const { t } = useTranslation();
  return (
    <div className={cn("grid grid-cols-2 gap-2", className)}>
      <Button asChild variant="outline" size="sm" className="h-9 rounded-xl">
        <a href={googleMapsDirectionsUrl(lat, lng)} target="_blank" rel="noopener noreferrer">
          <Navigation className="mr-1.5 h-3.5 w-3.5 text-primary" />
          {t("eventDetail.directionsGoogle")}
        </a>
      </Button>
      <Button asChild variant="outline" size="sm" className="h-9 rounded-xl">
        <a href={wazeDirectionsUrl(lat, lng)} target="_blank" rel="noopener noreferrer">
          <Navigation className="mr-1.5 h-3.5 w-3.5 text-primary" />
          {t("eventDetail.directionsWaze")}
        </a>
      </Button>
    </div>
  );
}
