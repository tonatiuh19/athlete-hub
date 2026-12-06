import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ExternalLink, FileText, Maximize2, ZoomIn } from "lucide-react";
import { loadPdfJs, type PdfDocument } from "@/lib/pdfjs";
import { ShimmerBone } from "@/components/home/homeSkeletonPrimitives";
import PdfPageCanvas from "@/components/events/registration/waiver/PdfPageCanvas";
import WaiverPdfReader from "@/components/events/registration/waiver/WaiverPdfReader";
import { logger } from "@/utils/logger";

interface WaiverPdfViewerProps {
  /** Same-origin / blob URL pdf.js can load (see `waiverPdfSrc`). */
  src: string;
  /** Original URL, only used for the error fallback link. */
  originalUrl: string;
  title: string;
}

/** US Letter — used for the skeleton before page sizes are known. */
const LETTER_ASPECT = 8.5 / 11;
/** Guardrail: responsivas are 1–3 pages; avoid rendering a whole book. */
const MAX_PAGES = 30;

type LoadState =
  | { status: "loading" }
  | { status: "ready"; doc: PdfDocument; aspects: number[] }
  | { status: "error" };

/**
 * Responsiva PDF rendered inline (pdf.js) so it reads inside the wizard on
 * every device; tapping a page opens the zoomable in-wizard reader.
 * pdf.js loads the document itself (like an <img src>) — no app data here.
 */
export default function WaiverPdfViewer({ src, originalUrl, title }: WaiverPdfViewerProps) {
  const { t } = useTranslation();
  const containerRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [readerPage, setReaderPage] = useState<number | null>(null);

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    let cancelled = false;
    // Destroying the loading task aborts the download and frees the worker.
    let loadingTask: { destroy: () => Promise<void> } | null = null;
    setState({ status: "loading" });

    void (async () => {
      try {
        const pdfjs = await loadPdfJs();
        if (cancelled) return;
        const task = pdfjs.getDocument({ url: src });
        loadingTask = task;
        const doc = await task.promise;
        const count = Math.min(doc.numPages, MAX_PAGES);
        const aspects: number[] = [];
        for (let n = 1; n <= count; n += 1) {
          const vp = (await doc.getPage(n)).getViewport({ scale: 1 });
          aspects.push(vp.width / vp.height);
        }
        if (cancelled) return;
        setState({ status: "ready", doc, aspects });
      } catch (err) {
        if (cancelled) return;
        logger.error("[waiver] PDF render failed", err);
        setState({ status: "error" });
      }
    })();

    return () => {
      cancelled = true;
      void loadingTask?.destroy();
    };
  }, [src]);

  if (state.status === "error") {
    return (
      <a
        href={originalUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="group flex items-center gap-3 rounded-xl border border-border bg-card p-3 min-w-0 transition-colors hover:border-primary/40"
      >
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <FileText className="h-5 w-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-foreground truncate">{title}</span>
          <span className="block text-xs text-muted-foreground">
            {t("registrationWizard.waiver.pdfError")}
          </span>
        </span>
        <ExternalLink className="h-4 w-4 shrink-0 text-muted-foreground group-hover:text-primary" />
      </a>
    );
  }

  const pageCount = state.status === "ready" ? state.aspects.length : 0;

  return (
    <div ref={containerRef} className="space-y-3 min-w-0">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground tabular-nums">
          {state.status === "ready"
            ? t("registrationWizard.waiver.pageCount", { count: pageCount })
            : t("registrationWizard.waiver.pdfLoading")}
        </p>
        {state.status === "ready" ? (
          <button
            type="button"
            onClick={() => setReaderPage(1)}
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary"
          >
            <Maximize2 className="h-3.5 w-3.5" />
            {t("registrationWizard.waiver.openReader")}
          </button>
        ) : null}
      </div>

      {state.status === "loading" ? (
        <ShimmerBone className="w-full rounded-md" style={{ aspectRatio: LETTER_ASPECT }} />
      ) : (
        <div className="space-y-3">
          {width > 0
            ? state.aspects.map((aspect, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => setReaderPage(i + 1)}
                  aria-label={t("registrationWizard.waiver.openPage", { page: i + 1 })}
                  className="group relative block w-full rounded-md text-left outline-none ring-offset-background focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                >
                  <PdfPageCanvas
                    doc={state.doc}
                    pageNumber={i + 1}
                    width={width}
                    aspect={aspect}
                    eager={i === 0}
                    className="transition-shadow group-hover:shadow-md"
                  />
                  {i === 0 ? (
                    <span className="pointer-events-none absolute bottom-3 left-1/2 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-foreground/85 px-3 py-1.5 text-xs font-semibold text-background shadow-lg backdrop-blur-sm">
                      <ZoomIn className="h-3.5 w-3.5" />
                      {t("registrationWizard.waiver.tapToZoom")}
                    </span>
                  ) : null}
                </button>
              ))
            : null}
        </div>
      )}

      {state.status === "ready" && readerPage != null ? (
        <WaiverPdfReader
          doc={state.doc}
          aspects={state.aspects}
          title={title}
          initialPage={readerPage}
          onClose={() => setReaderPage(null)}
        />
      ) : null}
    </div>
  );
}
