import { memo, useCallback, useState } from "react";
import Cropper, { type Area, type MediaSize } from "react-easy-crop";
import { useTranslation } from "react-i18next";
import { RotateCcw, ZoomIn } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { cn } from "@/lib/utils";
import { wholeImageFitZoom } from "@/utils/imageCrop";

interface EventImageCropWorkbenchProps {
  imageSrc: string;
  aspect?: number;
  /** Logo mode: start with the whole image inside the frame; zooming out adds padding. */
  fit?: boolean;
  onCropAreaChange: (croppedArea: Area, croppedAreaPixels: Area) => void;
}

/** Extra zoom-out room below "whole image fits" for breathing space around logos. */
const FIT_PADDING_FACTOR = 0.8;


function EventImageCropWorkbench({
  imageSrc,
  aspect,
  fit = false,
  onCropAreaChange,
}: EventImageCropWorkbenchProps) {
  const { t } = useTranslation();
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  /** Zoom where the whole image fits (fit mode); 1 otherwise. */
  const [fitZoom, setFitZoom] = useState(1);
  const minZoom = fit ? fitZoom * FIT_PADDING_FACTOR : 1;

  const handleMediaLoaded = useCallback(
    (media: MediaSize) => {
      if (!fit || !aspect) return;
      const next = wholeImageFitZoom(media.naturalWidth / media.naturalHeight, aspect);
      setFitZoom(next);
      setZoom(next);
    },
    [fit, aspect],
  );

  const handleCropAreaChange = useCallback(
    (croppedArea: Area, croppedAreaPixels: Area) => {
      onCropAreaChange(croppedArea, croppedAreaPixels);
    },
    [onCropAreaChange],
  );

  const resetCrop = () => {
    setCrop({ x: 0, y: 0 });
    setZoom(fit ? fitZoom : 1);
  };

  return (
    <>
      <div
        className={cn(
          "relative h-[min(55vh,440px)] shrink-0",
          // Logos render on a white chip publicly; show the padding the same way.
          fit ? "bg-logo-surface" : "bg-muted/20",
        )}
      >
        <Cropper
          image={imageSrc}
          crop={crop}
          zoom={zoom}
          aspect={aspect}
          minZoom={minZoom}
          maxZoom={3}
          zoomWithScroll={false}
          // Fit mode may show transparent space around the logo instead of cutting it.
          restrictPosition={!fit}
          onMediaLoaded={handleMediaLoaded}
          onCropChange={setCrop}
          onZoomChange={setZoom}
          onCropAreaChange={handleCropAreaChange}
          objectFit="contain"
          showGrid
          classes={{
            containerClassName: "rounded-none",
          }}
        />
      </div>

      <div className="shrink-0 space-y-3 border-t border-border px-4 py-4 sm:px-6">
        <div className="flex items-center gap-3">
          <ZoomIn className="h-4 w-4 shrink-0 text-muted-foreground" />
          <Slider
            value={[zoom]}
            min={minZoom}
            max={3}
            step={0.01}
            onValueChange={(value) => setZoom(value[0] ?? 1)}
            aria-label={t("staffPortal.eventEdit.imageCrop.zoom")}
          />
        </div>
        <Button type="button" variant="ghost" size="sm" onClick={resetCrop}>
          <RotateCcw className="mr-2 h-4 w-4" />
          {t("staffPortal.eventEdit.imageCrop.reset")}
        </Button>
      </div>
    </>
  );
}

export default memo(EventImageCropWorkbench);
