import { useEffect, useRef, useState } from "react";
import type { PdfDocument } from "@/lib/pdfjs";
import { ShimmerBone } from "@/components/home/homeSkeletonPrimitives";
import { cn } from "@/lib/utils";

interface PdfPageCanvasProps {
  doc: PdfDocument;
  pageNumber: number;
  /** CSS width in px; the bitmap is rendered at width × devicePixelRatio. */
  width: number;
  /** width / height of the page (keeps layout stable before render). */
  aspect: number;
  /** Render immediately instead of waiting to scroll near the viewport. */
  eager?: boolean;
  className?: string;
}

const MAX_DPR = 2;

/**
 * One PDF page drawn to a canvas. Lazy (renders when ~1 screen away) and
 * renders off-screen first, so re-renders on zoom never blank the page.
 */
export default function PdfPageCanvas({
  doc,
  pageNumber,
  width,
  aspect,
  eager = false,
  className,
}: PdfPageCanvasProps) {
  const holderRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [nearViewport, setNearViewport] = useState(eager);
  const [rendered, setRendered] = useState(false);
  const renderedOnceRef = useRef(false);

  useEffect(() => {
    if (nearViewport) return;
    const el = holderRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setNearViewport(true);
          io.disconnect();
        }
      },
      { rootMargin: "600px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [nearViewport]);

  useEffect(() => {
    if (!nearViewport || width <= 0) return;
    let cancelled = false;
    let task: { cancel: () => void; promise: Promise<unknown> } | null = null;

    // Debounce re-renders while the reader is being pinched / zoomed.
    const timer = window.setTimeout(
      async () => {
        try {
          const page = await doc.getPage(pageNumber);
          if (cancelled) return;
          const base = page.getViewport({ scale: 1 });
          const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
          const viewport = page.getViewport({ scale: (width / base.width) * dpr });

          const offscreen = document.createElement("canvas");
          offscreen.width = Math.floor(viewport.width);
          offscreen.height = Math.floor(viewport.height);
          task = page.render({ canvas: offscreen, viewport });
          await task.promise;
          if (cancelled) return;

          const visible = canvasRef.current;
          const ctx = visible?.getContext("2d");
          if (!visible || !ctx) return;
          visible.width = offscreen.width;
          visible.height = offscreen.height;
          ctx.drawImage(offscreen, 0, 0);
          renderedOnceRef.current = true;
          setRendered(true);
        } catch {
          // RenderingCancelledException on fast zoom/unmount — expected.
        }
      },
      renderedOnceRef.current ? 180 : 0,
    );

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      task?.cancel();
    };
  }, [doc, pageNumber, width, nearViewport]);

  return (
    <div
      ref={holderRef}
      className={cn("relative w-full overflow-hidden rounded-md bg-muted shadow-sm", className)}
      style={{ aspectRatio: aspect }}
    >
      {!rendered ? <ShimmerBone className="absolute inset-0 rounded-md" /> : null}
      <canvas
        ref={canvasRef}
        className={cn(
          "block h-full w-full transition-opacity duration-300",
          rendered ? "opacity-100" : "opacity-0",
        )}
      />
    </div>
  );
}
