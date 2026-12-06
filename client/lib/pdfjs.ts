/**
 * Lazy pdf.js loader — only pulled in when a waiver PDF is shown, so the
 * ~1 MB library + worker never weigh on the marketplace bundle.
 * Legacy build: supports older iOS Safari (common among athletes' phones).
 */
type PdfJsModule = typeof import("pdfjs-dist/legacy/build/pdf.mjs");

let loader: Promise<PdfJsModule> | null = null;

export function loadPdfJs(): Promise<PdfJsModule> {
  if (!loader) {
    loader = Promise.all([
      import("pdfjs-dist/legacy/build/pdf.mjs"),
      import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url"),
    ])
      .then(([pdfjs, worker]) => {
        pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
        return pdfjs;
      })
      .catch((err) => {
        loader = null; // allow a retry after a transient chunk-load failure
        throw err;
      });
  }
  return loader;
}

export type PdfDocument = Awaited<
  ReturnType<PdfJsModule["getDocument"]>["promise"]
>;
