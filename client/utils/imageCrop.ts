import type { Area } from "react-easy-crop";

const HERO_MAX_WIDTH = 1280;
const BANNER_MAX_WIDTH = 1600;
const SPONSOR_MAX_WIDTH = 1200;
const GALLERY_MAX_WIDTH = 1280;

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.addEventListener("load", () => resolve(image));
    image.addEventListener("error", reject);
    image.src = src;
  });
}

function pickOutputMime(role?: string): { mime: string; ext: string } {
  // Logos are always PNG: keeps transparency (WebP/GIF/SVG sources, "fit" padding) — JPEG
  // would turn every transparent pixel black.
  if (role === "sponsor") {
    return { mime: "image/png", ext: "png" };
  }
  return { mime: "image/jpeg", ext: "jpg" };
}

/**
 * Zoom at which the whole media fits inside the crop frame. react-easy-crop sizes the frame
 * as the largest `aspect` rect inside the media at zoom 1, so a square logo in a 3:1 frame
 * needs zoom 1/3 to be fully visible.
 */
export function wholeImageFitZoom(mediaAspect: number, cropAspect: number): number {
  if (!(mediaAspect > 0) || !(cropAspect > 0)) return 1;
  return Math.min(1, mediaAspect / cropAspect, cropAspect / mediaAspect);
}

/**
 * Maps a crop rect (which may extend past the image when zoomed out for padding) to the
 * drawable intersection. Explicit clipping instead of relying on drawImage's out-of-bounds
 * source handling, which differs across browsers (notably Safari).
 */
export function cropDrawRect(
  imageWidth: number,
  imageHeight: number,
  crop: Area,
  outWidth: number,
  outHeight: number,
): { sx: number; sy: number; sw: number; sh: number; dx: number; dy: number; dw: number; dh: number } | null {
  const sx0 = Math.max(0, crop.x);
  const sy0 = Math.max(0, crop.y);
  const sx1 = Math.min(imageWidth, crop.x + crop.width);
  const sy1 = Math.min(imageHeight, crop.y + crop.height);
  if (sx1 <= sx0 || sy1 <= sy0) return null;
  const scaleX = outWidth / crop.width;
  const scaleY = outHeight / crop.height;
  return {
    sx: sx0,
    sy: sy0,
    sw: sx1 - sx0,
    sh: sy1 - sy0,
    dx: (sx0 - crop.x) * scaleX,
    dy: (sy0 - crop.y) * scaleY,
    dw: (sx1 - sx0) * scaleX,
    dh: (sy1 - sy0) * scaleY,
  };
}

function maxWidthForRole(role?: string): number {
  if (role === "banner") return BANNER_MAX_WIDTH;
  if (role === "sponsor") return SPONSOR_MAX_WIDTH;
  if (role === "gallery") return GALLERY_MAX_WIDTH;
  return HERO_MAX_WIDTH;
}

export async function cropImageToBlob(
  imageSrc: string,
  pixelCrop: Area,
  options?: {
    role?: string;
    sourceType?: string;
    maxWidth?: number;
    quality?: number;
  },
): Promise<{ blob: Blob; mime: string; ext: string }> {
  const image = await loadImage(imageSrc);
  const { mime, ext } = pickOutputMime(options?.role);
  const maxWidth = options?.maxWidth ?? maxWidthForRole(options?.role);
  const scale = Math.min(1, maxWidth / pixelCrop.width);
  const width = Math.max(1, Math.round(pixelCrop.width * scale));
  const height = Math.max(1, Math.round(pixelCrop.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas not supported");
  }

  const rect = cropDrawRect(
    image.naturalWidth || image.width,
    image.naturalHeight || image.height,
    pixelCrop,
    width,
    height,
  );
  if (rect) {
    ctx.drawImage(image, rect.sx, rect.sy, rect.sw, rect.sh, rect.dx, rect.dy, rect.dw, rect.dh);
  }

  const quality = options?.quality ?? (mime === "image/jpeg" ? 0.9 : undefined);
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (result) => (result ? resolve(result) : reject(new Error("Crop failed"))),
      mime,
      quality,
    );
  });

  return { blob, mime, ext };
}

export async function cropImageToFile(
  imageSrc: string,
  pixelCrop: Area,
  originalName: string,
  options?: {
    role?: string;
    sourceType?: string;
  },
): Promise<File> {
  const { blob, mime, ext } = await cropImageToBlob(imageSrc, pixelCrop, options);
  const baseName = originalName.replace(/\.[^.]+$/, "") || "image";
  return new File([blob], `${baseName}-cropped.${ext}`, { type: mime });
}

export async function cropImageToPreviewUrl(
  imageSrc: string,
  pixelCrop: Area,
  options?: { role?: string; sourceType?: string; maxWidth?: number },
): Promise<string> {
  const { blob } = await cropImageToBlob(imageSrc, pixelCrop, {
    ...options,
    maxWidth: options?.maxWidth ?? 640,
    quality: 0.82,
  });
  return URL.createObjectURL(blob);
}
