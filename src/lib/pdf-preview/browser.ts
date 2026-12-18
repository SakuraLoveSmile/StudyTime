// Browser PDF.js adapter (ARCHITECTURE IF-03, AB-02: only pdf-preview/** and pdfjs-dist).
import type {
  PDFDocumentLoadingTask,
  PDFDocumentProxy,
  PDFPageProxy,
  RenderTask,
  TextLayer as PdfTextLayer,
} from 'pdfjs-dist';
import type { TextRun } from './quote-match';

export const PDF_ACTION_DEADLINE_MS = 30_000;
export const PDF_WORKER_SRC = '/pdfjs/pdf.worker.min.mjs';
export const PDF_CMAP_URL = '/pdfjs/cmaps/';
export const PDF_STANDARD_FONTS_URL = '/pdfjs/standard_fonts/';
export const PDF_WASM_URL = '/pdfjs/wasm/';
export const PDF_ICC_URL = '/pdfjs/iccs/';

export type PdfSessionErrorCode = 'cancelled' | 'open' | 'render';

export class PdfSessionError extends Error {
  readonly code: PdfSessionErrorCode;
  constructor(code: PdfSessionErrorCode, message: string, cause?: unknown) {
    super(message);
    this.name = 'PdfSessionError';
    this.code = code;
    if (cause !== undefined) (this as { cause?: unknown }).cause = cause;
  }
}

export interface PdfPageTarget {
  canvas: HTMLCanvasElement;
  textLayer: HTMLDivElement;
  /** CSS pixel width of the raster page (inside the paper border). */
  width: number;
}

export interface RenderedPdfPage {
  pageNumber: number;
  width: number;
  height: number;
  runs: TextRun[];
  /** One span per run in the same order; empty or detached spans have no geometry. */
  textDivs: HTMLSpanElement[];
}

export interface PdfSession {
  /** Fetch and load the document; idempotent while a loaded document lives. */
  open(): Promise<{ numPages: number }>;
  /** Paint one page into the supplied canvas and text-layer container. */
  renderPage(pageNumber: number, target: PdfPageTarget): Promise<RenderedPdfPage>;
  /** Cancel the active render/load, keeping a loaded document for later pages. */
  cancel(): void;
  /** Destroy the document, worker and all pending work. */
  dispose(): Promise<void>;
}

/** Development/test only seam for controlled render outcomes; removed from production builds. */
interface PdfTestSeam {
  openDelayMs?: number;
  openDelaysMs?: number[];
  pageDelayMs?: Record<string, number>;
  failOpen?: number;
  failPages?: Record<string, number>;
  failTextLayer?: boolean;
  renderHoldMs?: Record<string, number>;
  deadlineMs?: number;
  log?: string[];
  inFlightRenders?: number;
  maxInFlightRenders?: number;
}

function seamLog(event: string): void {
  testSeam()?.log?.push(event);
}

function testSeam(): PdfTestSeam | null {
  if (process.env.NODE_ENV === 'production') return null;
  return (globalThis as typeof globalThis & { __shixiPdfTest?: PdfTestSeam }).__shixiPdfTest ?? null;
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 30s upper bound per active action; the dev/test seam may shorten it for controlled timeout tests. */
export function actionDeadlineMs(): number {
  const seam = testSeam();
  return seam?.deadlineMs && seam.deadlineMs > 0 ? seam.deadlineMs : PDF_ACTION_DEADLINE_MS;
}

function isCancelError(error: unknown): boolean {
  if (error instanceof PdfSessionError && error.code === 'cancelled') return true;
  const name = (error as { name?: string } | null)?.name;
  return name === 'RenderingCancelledException' || name === 'AbortException';
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function openPdf(sourceId: string): PdfSession {
  const url = `/files/${encodeURIComponent(sourceId)}.pdf`;
  let disposed = false;
  let epoch = 0;
  let openToken = 0;
  let loadingTask: PDFDocumentLoadingTask | null = null;
  let document: PDFDocumentProxy | null = null;
  let openPromise: Promise<{ numPages: number }> | null = null;
  interface ActiveRenderInfo { task: RenderTask; page: number; ended: boolean; }
  let activeRenderInfo: ActiveRenderInfo | null = null;
  let activeRenderPromise: Promise<unknown> | null = null;
  let activeText: PdfTextLayer | null = null;
  let activeTextPromise: Promise<unknown> | null = null;
  let renderSerial = 0;

  const stale = (token: number) => disposed || token !== epoch;

  function seamRenderTaskStart(pageNumber: number) {
    seamLog(`render:task-start:${pageNumber}`);
    const seam = testSeam();
    if (!seam) return;
    seam.inFlightRenders = (seam.inFlightRenders ?? 0) + 1;
    seam.maxInFlightRenders = Math.max(seam.maxInFlightRenders ?? 0, seam.inFlightRenders);
  }

  function seamRenderTaskEnd(pageNumber: number) {
    seamLog(`render:task-end:${pageNumber}`);
    const seam = testSeam();
    if (seam) seam.inFlightRenders = Math.max(0, (seam.inFlightRenders ?? 1) - 1);
  }

  function cancelActiveTasks(logCancel: boolean): void {
    if (activeRenderInfo) {
      const info = activeRenderInfo;
      activeRenderInfo = null;
      if (logCancel) seamLog(`render:cancel-task:${info.page}`);
      if (!info.ended) {
        info.ended = true;
        seamRenderTaskEnd(info.page);
      }
      try { info.task.cancel(); } catch { /* task already settled */ }
    }
    if (activeText) {
      try { activeText.cancel(); } catch { /* already settled */ }
      activeText = null;
    }
  }

  function takePendingRenderPromises(): Promise<unknown>[] {
    const pending: Promise<unknown>[] = [];
    if (activeRenderPromise) { pending.push(activeRenderPromise); activeRenderPromise = null; }
    if (activeTextPromise) { pending.push(activeTextPromise); activeTextPromise = null; }
    return pending;
  }

  async function cancelActiveRenderWork(): Promise<void> {
    cancelActiveTasks(true);
    const pending = takePendingRenderPromises();
    if (pending.length) await Promise.allSettled(pending);
  }

  async function load(): Promise<{ numPages: number }> {
    if (disposed) throw new PdfSessionError('cancelled', 'session disposed');
    if (document) return { numPages: document.numPages };
    if (openPromise) return openPromise;
    const token = ++openToken;
    const startEpoch = epoch;
    const promise = (async () => {
      let pdfjs: typeof import('pdfjs-dist') | null = null;
      let task: PDFDocumentLoadingTask | null = null;
      try {
        const seam = testSeam();
        seamLog('open:start');
        const scheduledDelay = seam?.openDelaysMs?.length ? seam.openDelaysMs.shift() : seam?.openDelayMs;
        if (scheduledDelay) {
          await wait(scheduledDelay);
          if (disposed || token !== openToken || epoch !== startEpoch) {
            seamLog('open:cancelled');
            throw new PdfSessionError('cancelled', 'open cancelled');
          }
        }
        if (seam?.failOpen && seam.failOpen > 0) {
          seam.failOpen -= 1;
          seamLog('open:fail');
          throw new PdfSessionError('open', 'controlled open failure');
        }
        pdfjs = await import('pdfjs-dist');
        if (disposed || token !== openToken || epoch !== startEpoch) throw new PdfSessionError('cancelled', 'open cancelled');
        pdfjs.GlobalWorkerOptions.workerSrc = PDF_WORKER_SRC;
        task = pdfjs.getDocument({
          url,
          cMapUrl: PDF_CMAP_URL,
          cMapPacked: true,
          standardFontDataUrl: PDF_STANDARD_FONTS_URL,
          wasmUrl: PDF_WASM_URL,
          iccUrl: PDF_ICC_URL,
        });
        loadingTask = task;
        const loaded = await task.promise;
        if (disposed || token !== openToken) {
          await task.destroy().catch(() => {});
          throw new PdfSessionError('cancelled', 'open cancelled');
        }
        document = loaded;
        seamLog('open:done');
        return { numPages: loaded.numPages };
      } catch (error) {
        if (task) {
          if (loadingTask === task) loadingTask = null;
          await task.destroy().catch(() => {});
        }
        if (isCancelError(error) || disposed || token !== openToken) {
          throw new PdfSessionError('cancelled', 'open cancelled', error);
        }
        throw error instanceof PdfSessionError ? error : new PdfSessionError('open', errorMessage(error), error);
      }
    })();
    openPromise = promise;
    promise.then(
      () => { if (openPromise === promise) openPromise = null; },
      () => { if (openPromise === promise) openPromise = null; },
    );
    return promise;
  }

  async function renderPage(pageNumber: number, target: PdfPageTarget): Promise<RenderedPdfPage> {
    if (disposed) throw new PdfSessionError('cancelled', 'session disposed');
    if (!document) throw new PdfSessionError('render', 'document not loaded');
    const myRender = ++renderSerial;
    const startEpoch = epoch;
    const ensureCurrent = () => {
      if (stale(startEpoch) || renderSerial !== myRender) throw new PdfSessionError('cancelled', 'render cancelled');
    };
    await cancelActiveRenderWork();
    ensureCurrent();
    const seam = testSeam();
    seamLog(`render:start:${pageNumber}`);
    const delay = seam?.pageDelayMs?.[String(pageNumber)];
    if (delay) {
      await wait(delay);
      try { ensureCurrent(); } catch (error) { seamLog(`render:cancelled:${pageNumber}`); throw error; }
    }
    if (seam?.failPages && (seam.failPages[String(pageNumber)] ?? 0) > 0) {
      seam.failPages![String(pageNumber)] = seam.failPages![String(pageNumber)]! - 1;
      seamLog(`render:fail:${pageNumber}`);
      throw new PdfSessionError('render', 'controlled render failure');
    }

    let pdfjs: typeof import('pdfjs-dist');
    try {
      pdfjs = await import('pdfjs-dist');
    } catch (error) {
      throw new PdfSessionError('render', errorMessage(error), error);
    }
    ensureCurrent();

    let viewportWidth = target.width;
    let viewportHeight = target.width;
    let viewportScale = 1;
    let loadedPage: PDFPageProxy | null = null;
    try {
      const page = await document.getPage(pageNumber);
      loadedPage = page;
      ensureCurrent();
      const base = page.getViewport({ scale: 1 });
      const scale = target.width / base.width;
      const viewport = page.getViewport({ scale });
      viewportScale = viewport.scale;
      viewportWidth = viewport.width;
      viewportHeight = viewport.height;

      const pixelRatio = typeof window === 'undefined' ? 1 : Math.max(1, window.devicePixelRatio || 1);
      const canvas = target.canvas;
      canvas.width = Math.max(1, Math.floor(viewport.width * pixelRatio));
      canvas.height = Math.max(1, Math.floor(viewport.height * pixelRatio));
      canvas.style.width = `${viewport.width}px`;
      canvas.style.height = `${viewport.height}px`;
      const context = canvas.getContext('2d', { alpha: false });
      if (!context) throw new PdfSessionError('render', '2d canvas is unavailable');
      ensureCurrent();
      const renderTask = page.render({
        canvas,
        canvasContext: context,
        viewport,
        annotationMode: pdfjs.AnnotationMode.DISABLE,
        intent: 'display',
        background: 'rgb(255,255,255)',
        ...(pixelRatio !== 1 ? { transform: [pixelRatio, 0, 0, pixelRatio, 0, 0] } : {}),
      });
      const renderPromise = renderTask.promise;
      const settledRenderPromise = renderPromise.catch(() => undefined);
      const info: ActiveRenderInfo = { task: renderTask, page: pageNumber, ended: false };
      activeRenderInfo = info;
      activeRenderPromise = settledRenderPromise;
      seamRenderTaskStart(pageNumber);
      try {
        const holdMs = seam?.renderHoldMs?.[String(pageNumber)];
        if (holdMs) {
          await wait(holdMs);
          ensureCurrent();
        }
        await renderPromise;
      } catch (error) {
        if (isCancelError(error) || stale(startEpoch) || renderSerial !== myRender) {
          throw new PdfSessionError('cancelled', 'render cancelled', error);
        }
        throw new PdfSessionError('render', errorMessage(error), error);
      } finally {
        if (!info.ended) {
          info.ended = true;
          seamRenderTaskEnd(pageNumber);
        }
        if (activeRenderInfo === info) activeRenderInfo = null;
        if (activeRenderPromise === settledRenderPromise) activeRenderPromise = null;
      }
      ensureCurrent();
    } catch (error) {
      if (isCancelError(error) || stale(startEpoch) || renderSerial !== myRender) throw new PdfSessionError('cancelled', 'render cancelled', error);
      throw error instanceof PdfSessionError ? error : new PdfSessionError('render', errorMessage(error), error);
    }

    // A text-layer-only failure after a successfully painted page is not a file failure:
    // return no runs so the viewer presents the page without a guessed highlight.
    let runs: TextRun[] = [];
    let textDivs: HTMLSpanElement[] = [];
    try {
      if (seam?.failTextLayer) throw new Error('controlled text layer failure');
      const page = loadedPage;
      if (!page) throw new Error('page unavailable');
      const textContent = await page.getTextContent();
      ensureCurrent();
      const container = target.textLayer;
      container.replaceChildren();
      container.style.setProperty('--total-scale-factor', String(viewportScale));
      container.style.setProperty('--scale-factor', String(viewportScale));
      container.style.setProperty('--scale-round-x', '1px');
      container.style.setProperty('--scale-round-y', '1px');
      const textViewport = page.getViewport({ scale: viewportScale });
      const textLayer = new pdfjs.TextLayer({ textContentSource: textContent, container, viewport: textViewport });
      const textPromise = textLayer.render() as Promise<unknown>;
      const settledTextPromise = textPromise.catch(() => undefined);
      activeText = textLayer;
      activeTextPromise = settledTextPromise;
      try {
        await textPromise;
        ensureCurrent();
        const divs = (textLayer.textDivs ?? []) as HTMLSpanElement[];
        const items = textContent.items.flatMap((item) => {
          if (typeof (item as { str?: unknown }).str !== 'string') return [];
          return [{ text: (item as { str: string }).str, hasEOL: Boolean((item as { hasEOL?: boolean }).hasEOL) }];
        });
        if (divs.length === items.length && items.length > 0) {
          runs = items;
          textDivs = divs;
        } else {
          container.replaceChildren();
          runs = [];
          textDivs = [];
        }
      } finally {
        if (activeText === textLayer) activeText = null;
        if (activeTextPromise === settledTextPromise) activeTextPromise = null;
      }
    } catch (error) {
      if (stale(startEpoch) || renderSerial !== myRender || isCancelError(error)) throw new PdfSessionError('cancelled', 'render cancelled', error);
      target.textLayer.replaceChildren();
      runs = [];
      textDivs = [];
    }

    seamLog(`render:done:${pageNumber}`);
    return { pageNumber, width: viewportWidth, height: viewportHeight, runs, textDivs };
  }

  function cancel(): void {
    seamLog('cancel');
    epoch += 1;
    renderSerial += 1;
    cancelActiveTasks(true);
    if (!document && loadingTask) {
      openToken += 1;
      const task = loadingTask;
      loadingTask = null;
      openPromise = null;
      void task.destroy().catch(() => {});
    }
  }

  async function dispose(): Promise<void> {
    if (disposed) return;
    seamLog('dispose');
    disposed = true;
    epoch += 1;
    renderSerial += 1;
    openToken += 1;
    cancelActiveTasks(true);
    const pending = takePendingRenderPromises();
    const task = loadingTask;
    loadingTask = null;
    openPromise = null;
    document = null;
    if (pending.length) await Promise.allSettled(pending);
    if (task) await task.destroy().catch(() => {});
  }

  return { open: load, renderPage, cancel, dispose };
}
