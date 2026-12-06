import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Minus, Plus, X } from "lucide-react";
import type { PdfDocument } from "@/lib/pdfjs";
import { Button } from "@/components/ui/button";
import PdfPageCanvas from "@/components/events/registration/waiver/PdfPageCanvas";

interface WaiverPdfReaderProps {
  doc: PdfDocument;
  /** width / height per page (index 0 = page 1). */
  aspects: number[];
  title: string;
  initialPage: number;
  onClose: () => void;
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 4;
const STEP = 0.5;
const PAGE_GAP_PX = 12;
const SIDE_PADDING_PX = 16;

const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

/**
 * Full-screen reader inside the registration wizard (covers the dialog, not
 * the page). Pinch / double-tap / buttons zoom around the touch point, pages
 * pan in both axes, and Esc closes only the reader — not the wizard.
 */
export default function WaiverPdfReader({
  doc,
  aspects,
  title,
  initialPage,
  onClose,
}: WaiverPdfReaderProps) {
  const { t } = useTranslation();
  const scrollRef = useRef<HTMLDivElement>(null);
  const pageRefs = useRef<(HTMLDivElement | null)[]>([]);
  const [baseWidth, setBaseWidth] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [currentPage, setCurrentPage] = useState(initialPage);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  /** Touch double-tap already handled — ignore the synthetic dblclick. */
  const ignoreDblClickUntilRef = useRef(0);
  /** Content point (pre-zoom px) to keep under the finger after a zoom. */
  const anchorRef = useRef<{ x: number; y: number; cx: number; cy: number; ratio: number } | null>(
    null,
  );

  // Fit-to-width base size.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const measure = () => setBaseWidth(Math.max(0, el.clientWidth - SIDE_PADDING_PX * 2));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Open at the tapped page.
  useLayoutEffect(() => {
    if (baseWidth <= 0) return;
    const el = scrollRef.current;
    const target = pageRefs.current[initialPage - 1];
    if (el && target) el.scrollTop = target.offsetTop - PAGE_GAP_PX;
    // Only on first layout — later width changes come from zoom.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseWidth > 0]);

  /** Zoom keeping viewport point (cx, cy) fixed over the same content. */
  const zoomTo = useCallback((next: number, cx?: number, cy?: number) => {
    const el = scrollRef.current;
    const prev = zoomRef.current;
    const target = clampZoom(next);
    if (!el || target === prev) return;
    const px = cx ?? el.clientWidth / 2;
    const py = cy ?? el.clientHeight / 2;
    anchorRef.current = {
      x: el.scrollLeft + px,
      y: el.scrollTop + py,
      cx: px,
      cy: py,
      ratio: target / prev,
    };
    setZoom(target);
  }, []);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    const a = anchorRef.current;
    if (!el || !a) return;
    anchorRef.current = null;
    el.scrollLeft = a.x * a.ratio - a.cx;
    el.scrollTop = a.y * a.ratio - a.cy;
  }, [zoom]);

  // Pinch + double-tap (non-passive so the browser doesn't zoom the page).
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let pinch: { dist: number; zoom: number } | null = null;
    let lastTap = 0;

    const dist = (e: TouchEvent) =>
      Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY,
      );
    const center = (e: TouchEvent) => {
      const r = el.getBoundingClientRect();
      return {
        x: (e.touches[0].clientX + e.touches[1].clientX) / 2 - r.left,
        y: (e.touches[0].clientY + e.touches[1].clientY) / 2 - r.top,
      };
    };

    const onStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        pinch = { dist: dist(e), zoom: zoomRef.current };
      }
    };
    const onMove = (e: TouchEvent) => {
      if (!pinch || e.touches.length !== 2) return;
      e.preventDefault();
      const c = center(e);
      zoomTo(pinch.zoom * (dist(e) / pinch.dist), c.x, c.y);
    };
    const onEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) pinch = null;
      if (e.touches.length > 0 || e.changedTouches.length !== 1) return;
      const now = Date.now();
      if (now - lastTap < 300) {
        const r = el.getBoundingClientRect();
        const tp = e.changedTouches[0];
        zoomTo(zoomRef.current > 1 ? 1 : 2, tp.clientX - r.left, tp.clientY - r.top);
        ignoreDblClickUntilRef.current = now + 500;
        lastTap = 0;
      } else {
        lastTap = now;
      }
    };

    el.addEventListener("touchstart", onStart, { passive: true });
    el.addEventListener("touchmove", onMove, { passive: false });
    el.addEventListener("touchend", onEnd, { passive: true });
    return () => {
      el.removeEventListener("touchstart", onStart);
      el.removeEventListener("touchmove", onMove);
      el.removeEventListener("touchend", onEnd);
    };
  }, [zoomTo]);

  // Esc closes the reader only: capture on window runs before Radix's
  // document-level Escape handler that would close the whole wizard.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      e.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const probe = el.scrollTop + el.clientHeight / 3;
    let page = 1;
    pageRefs.current.forEach((p, i) => {
      if (p && p.offsetTop <= probe) page = i + 1;
    });
    setCurrentPage(page);
  };

  const pageWidth = baseWidth * zoom;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-[70] flex flex-col bg-background animate-in fade-in-0 zoom-in-95 duration-200"
    >
      <div className="flex shrink-0 items-center gap-3 border-b border-border px-4 py-3 max-md:pt-[max(0.75rem,env(safe-area-inset-top,0px))]">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-foreground">{title}</p>
          <p className="text-xs text-muted-foreground tabular-nums">
            {t("registrationWizard.waiver.pageOf", {
              current: currentPage,
              total: aspects.length,
            })}
          </p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-9 w-9 shrink-0 rounded-full"
          onClick={onClose}
          aria-label={t("registrationWizard.waiver.closeReader")}
        >
          <X className="h-5 w-5" />
        </Button>
      </div>

      <div
        ref={scrollRef}
        onScroll={onScroll}
        onDoubleClick={(e) => {
          if (Date.now() < ignoreDblClickUntilRef.current) return;
          const r = e.currentTarget.getBoundingClientRect();
          zoomTo(zoom > 1 ? 1 : 2, e.clientX - r.left, e.clientY - r.top);
        }}
        className="relative min-h-0 flex-1 overflow-auto overscroll-contain bg-muted/40 [touch-action:pan-x_pan-y]"
        style={{ padding: SIDE_PADDING_PX }}
      >
        <div className="mx-auto flex flex-col" style={{ width: pageWidth, gap: PAGE_GAP_PX }}>
          {pageWidth > 0
            ? aspects.map((aspect, i) => (
                <div
                  key={i}
                  ref={(node) => {
                    pageRefs.current[i] = node;
                  }}
                >
                  <PdfPageCanvas
                    doc={doc}
                    pageNumber={i + 1}
                    width={pageWidth}
                    aspect={aspect}
                    eager={Math.abs(i + 1 - initialPage) <= 1}
                  />
                </div>
              ))
            : null}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2 border-t border-border bg-background px-4 pt-3 pb-4 max-md:pb-[max(1rem,env(safe-area-inset-bottom,0px))]">
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="h-10 w-10"
          onClick={() => zoomTo(zoom - STEP)}
          disabled={zoom <= MIN_ZOOM}
          aria-label={t("registrationWizard.waiver.zoomOut")}
        >
          <Minus className="h-4 w-4" />
        </Button>
        <span className="w-14 text-center text-sm font-semibold tabular-nums" aria-live="polite">
          {Math.round(zoom * 100)}%
        </span>
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="h-10 w-10"
          onClick={() => zoomTo(zoom + STEP)}
          disabled={zoom >= MAX_ZOOM}
          aria-label={t("registrationWizard.waiver.zoomIn")}
        >
          <Plus className="h-4 w-4" />
        </Button>
        <Button type="button" className="ml-auto flex-1 max-w-[12rem]" onClick={onClose}>
          {t("registrationWizard.waiver.doneReading")}
        </Button>
      </div>
    </div>
  );
}
