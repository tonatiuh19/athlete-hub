import heic2any from "heic2any";
import api, { staffAuthHeaders } from "@/lib/api";
import type { EventImageRole } from "@/constants/eventImageContexts";
import type { StaffFetchImageResponse } from "@shared/api";
import { isStaffProxyableImageUrl, normalizeCdnUploadUrl } from "@shared/cdnUrl";

const ROLE_MAX_WIDTH: Record<EventImageRole, number> = {
  hero: 1280,
  banner: 1600,
  sponsor: 1200,
  gallery: 1280,
};

const MAX_BYTES = 500 * 1024;
const OUTPUT_JPEG = "image/jpeg";

function isHeicFile(file: File): boolean {
  const name = file.name.toLowerCase();
  const type = file.type.toLowerCase();
  return (
    name.endsWith(".heic") ||
    name.endsWith(".heif") ||
    type.includes("heic") ||
    type.includes("heif")
  );
}

export function isSvgFile(file: File): boolean {
  return file.type === "image/svg+xml" || file.name.toLowerCase().endsWith(".svg");
}

/** Longest side for rasterized SVG logos — crisp at 2x in every sponsor slot. */
const SVG_RASTER_MAX_SIDE = 1600;

/**
 * Rasterizes an SVG to a transparent PNG in the browser. SVGs are never stored (they can
 * carry scripts); only the PNG is uploaded. SVGs without width/height use their viewBox.
 */
export async function rasterizeSvgFile(file: File): Promise<File> {
  const url = URL.createObjectURL(new Blob([await file.text()], { type: "image/svg+xml" }));
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("svg_decode_failed"));
      el.src = url;
    });
    const w0 = img.naturalWidth || img.width || SVG_RASTER_MAX_SIDE;
    const h0 = img.naturalHeight || img.height || Math.round(SVG_RASTER_MAX_SIDE / 3);
    const scale = SVG_RASTER_MAX_SIDE / Math.max(w0, h0);
    const width = Math.max(1, Math.round(w0 * scale));
    const height = Math.max(1, Math.round(h0 * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("canvas_unavailable");
    ctx.drawImage(img, 0, 0, width, height);
    const blob = await canvasToBlob(canvas, "image/png");
    const baseName = file.name.replace(/\.svg$/i, "") || "logo";
    return new File([blob], `${baseName}.png`, { type: "image/png" });
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function normalizeImageUploadFile(file: File): Promise<File> {
  if (isSvgFile(file)) return rasterizeSvgFile(file);
  if (!isHeicFile(file)) return file;

  const converted = await heic2any({
    blob: file,
    toType: OUTPUT_JPEG,
    quality: 0.92,
  });
  const blob = Array.isArray(converted) ? converted[0] : converted;
  const baseName = file.name.replace(/\.(heic|heif)$/i, "") || "photo";
  return new File([blob], `${baseName}.jpg`, { type: OUTPUT_JPEG });
}

function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("blob_failed"))),
      mime,
      quality,
    );
  });
}

export async function prepareEventImageFile(
  file: File,
  role: EventImageRole = "hero",
): Promise<File> {
  const normalized = await normalizeImageUploadFile(file);
  if (!normalized.type.startsWith("image/")) {
    return normalized;
  }

  // Logos are always PNG so transparency survives (WebP/GIF/SVG sources, crop padding).
  const preservePng = role === "sponsor";
  const outputMime = preservePng ? "image/png" : OUTPUT_JPEG;
  const maxWidth = ROLE_MAX_WIDTH[role];

  const bitmap = await createImageBitmap(normalized);
  const scale = Math.min(1, maxWidth / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    bitmap.close();
    return normalized;
  }

  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  if (preservePng) {
    const blob = await canvasToBlob(canvas, outputMime);
    const baseName = normalized.name.replace(/\.[^.]+$/, "") || role;
    return new File([blob], `${baseName}.png`, { type: outputMime });
  }

  let quality = 0.82;
  let blob = await canvasToBlob(canvas, outputMime, quality);
  while (blob.size > MAX_BYTES && quality > 0.5) {
    quality -= 0.06;
    blob = await canvasToBlob(canvas, outputMime, quality);
  }

  const baseName = normalized.name.replace(/\.[^.]+$/, "") || role;
  return new File([blob], `${baseName}.jpg`, { type: outputMime });
}

/** @deprecated Use prepareEventImageFile(file, "hero") */
export async function prepareEventHeroFile(file: File): Promise<File> {
  return prepareEventImageFile(file, "hero");
}

function blobToFile(blob: Blob, fallbackName: string): File {
  const ext = blob.type.includes("png") ? "png" : "jpg";
  return new File([blob], `${fallbackName}.${ext}`, { type: blob.type });
}

async function fetchBlobUrlAsFile(url: string, fallbackName: string): Promise<File | null> {
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    const blob = await response.blob();
    if (!blob.type.startsWith("image/")) return null;
    return blobToFile(blob, fallbackName);
  } catch {
    return null;
  }
}

async function fetchImageViaStaffProxy(
  url: string,
  fallbackName: string,
  isAdmin: boolean,
): Promise<File | null> {
  const endpoint = isAdmin ? "/admin/events/fetch-image" : "/organizer/events/fetch-image";
  const { data } = await api.post<StaffFetchImageResponse>(
    endpoint,
    { url },
    { headers: staffAuthHeaders },
  );

  const binary = atob(data.dataBase64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }

  const blob = new Blob([bytes], { type: data.mimeType || "image/jpeg" });
  if (!blob.type.startsWith("image/")) return null;
  return blobToFile(blob, fallbackName);
}

export async function fetchRemoteImageAsFile(
  url: string,
  fallbackName = "image",
  isAdmin = false,
): Promise<File | null> {
  const normalized = normalizeCdnUploadUrl(url) ?? url;

  if (normalized.startsWith("blob:")) {
    const file = await fetchBlobUrlAsFile(normalized, fallbackName);
    return file ? normalizeImageUploadFile(file) : null;
  }

  if (isStaffProxyableImageUrl(normalized)) {
    try {
      const file = await fetchImageViaStaffProxy(normalized, fallbackName, isAdmin);
      return file ? normalizeImageUploadFile(file) : null;
    } catch {
      return null;
    }
  }

  try {
    const response = await fetch(normalized);
    if (!response.ok) return null;
    const blob = await response.blob();
    if (!blob.type.startsWith("image/")) return null;
    return normalizeImageUploadFile(blobToFile(blob, fallbackName));
  } catch {
    return null;
  }
}
