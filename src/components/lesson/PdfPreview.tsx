'use client';

import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { t } from '@/copy/zh-CN';
import type { PdfPageLocation } from '@/lib/view/types';
import { actionDeadlineMs, openPdf, type PdfSession } from '@/lib/pdf-preview/browser';
import { matchQuote, type MatchRange, type TextRun } from '@/lib/pdf-preview/quote-match';
import styles from './PdfPreview.module.css';

export interface PreviewRequest {
  sourceId: string;
  cardId: string;
  location: PdfPageLocation;
  title: string;
  quote: { text: string; before: string; after: string; verified: boolean };
}

interface Props {
  request: PreviewRequest;
  layout: 'side' | 'full';
  onRequestClose: () => void;
}

type ActionMode = 'open' | 'later';
type FocusControl = 'prev' | 'next' | 'input' | 'back';

type Phase =
  | { kind: 'loading'; page: number; mode: ActionMode; hint: boolean }
  | { kind: 'error'; page: number; mode: ActionMode }
  | {
      kind: 'ready';
      page: number;
      numPages: number;
      widthOuter: number;
      canvas: HTMLCanvasElement;
      textLayer: HTMLDivElement;
      runs: TextRun[];
      textDivs: HTMLSpanElement[];
      match: MatchRange[] | null;
      browse: boolean;
    };

type ScrollPlan =
  | { kind: 'page'; page: number }
  | { kind: 'resize'; ratio: number; realignMark: boolean };

interface PaperAnchor {
  widthOuter: number;
  scrollTop: number;
  max: number;
  ratio: number;
  inReading: boolean;
}

const READ_TOP = 14;
const READ_BOTTOM_RATIO = 0.69;
const SCROLL_TARGET_PX = 158;
const SCROLL_TARGET_RATIO = 0.28;

function targetPage(request: PreviewRequest): number {
  return request.location.kind === 'known' ? request.location.page : 1;
}

function measurePaperWidth(viewport: HTMLElement): number {
  const style = getComputedStyle(viewport);
  const padding = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
  const available = viewport.getBoundingClientRect().width - padding;
  if (!Number.isFinite(available) || available <= 0) return 0;
  return Math.max(40, Math.min(610, available));
}

function Chevron({ direction }: { direction: 'prev' | 'next' }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24">
    <path d={direction === 'prev' ? 'm15 6-6 6 6 6' : 'm9 6 6 6-6 6'} />
  </svg>;
}

function CloseGlyph() {
  return <svg aria-hidden="true" viewBox="0 0 24 24"><path d="m6 6 12 12M18 6 6 18" /></svg>;
}

export function PdfPreview({ request, layout, onRequestClose }: Props) {
  const [phase, setPhase] = useState<Phase>(() => ({
    kind: 'loading',
    page: targetPage(request),
    mode: 'open',
    hint: request.location.kind === 'known',
  }));
  const [draft, setDraft] = useState('');
  const [invalid, setInvalid] = useState(false);
  const statusId = useId();
  const titleId = useId();

  const phaseRef = useRef<Phase>(phase);
  const panelRef = useRef<HTMLElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const prevRef = useRef<HTMLButtonElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const paperRef = useRef<HTMLElement>(null);
  const quoteRef = useRef<HTMLDivElement | null>(null);

  const sessionRef = useRef<PdfSession | null>(null);
  const genRef = useRef(0);
  const deadlineRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const busyRef = useRef(false);
  const retryTargetRef = useRef<{ page: number; mode: ActionMode } | null>(null);
  const lastModeRef = useRef<ActionMode>('open');
  const pendingNavFocusRef = useRef<{ control: FocusControl } | null>(null);
  const headingAutoFocusRef = useRef(false);
  const retryAutoFocusRef = useRef(false);
  const scrollPlanRef = useRef<ScrollPlan | null>(null);
  const paperAnchorRef = useRef<PaperAnchor | null>(null);
  const closeRequestRef = useRef(onRequestClose);
  const mountedRef = useRef(true);

  const citationPage = request.location.kind === 'known' ? request.location.page : null;

  function clearDeadline() {
    if (deadlineRef.current !== null) {
      clearTimeout(deadlineRef.current);
      deadlineRef.current = null;
    }
  }

  function focusTitle() {
    titleRef.current?.focus({ preventScroll: true });
  }

  function beginFocusTransfer(control: FocusControl) {
    const active = document.activeElement as HTMLElement | null;
    const engaged = control === 'prev' ? prevRef.current
      : control === 'next' ? nextRef.current
        : control === 'input' ? inputRef.current
          : backRef.current;
    const panel = panelRef.current;
    const leaving = [prevRef.current, nextRef.current, inputRef.current, backRef.current].includes(active as HTMLButtonElement);
    const engagedFocused = Boolean(engaged && (active === engaged || !active || active === document.body || !panel?.contains(active)));
    pendingNavFocusRef.current = { control };
    if (leaving || engagedFocused) {
      headingAutoFocusRef.current = true;
      focusTitle();
    }
  }

  function applyQuoteIntoView() {
    const viewport = viewportRef.current;
    const quote = quoteRef.current;
    if (!viewport || !quote) return;
    const view = viewport.getBoundingClientRect();
    const mark = quote.getBoundingClientRect();
    const top = mark.top - view.top;
    const bottom = mark.bottom - view.top;
    if (top >= READ_TOP && bottom <= view.height * READ_BOTTOM_RATIO) return;
    const offset = Math.min(SCROLL_TARGET_PX, view.height * SCROLL_TARGET_RATIO);
    const max = Math.max(0, viewport.scrollHeight - viewport.clientHeight);
    viewport.scrollTop = Math.max(0, Math.min(max, viewport.scrollTop + top - offset));
  }

  function measurePaperAnchor(widthOuter: number): PaperAnchor | null {
    const viewport = viewportRef.current;
    if (!viewport) return null;
    const max = Math.max(0, viewport.scrollHeight - viewport.clientHeight);
    const scrollTop = viewport.scrollTop;
    let inReading = false;
    const quote = quoteRef.current;
    if (quote) {
      const view = viewport.getBoundingClientRect();
      const mark = quote.getBoundingClientRect();
      const top = mark.top - view.top;
      const bottom = mark.bottom - view.top;
      inReading = top >= READ_TOP && bottom <= view.height * READ_BOTTOM_RATIO;
    }
    return { widthOuter, scrollTop, max, ratio: max > 0 ? scrollTop / max : 0, inReading };
  }

  function updatePaperAnchorFromScroll() {
    const viewport = viewportRef.current;
    const anchor = paperAnchorRef.current;
    if (!viewport || !anchor) return;
    const outer = measurePaperWidth(viewport);
    if (Math.abs(outer - anchor.widthOuter) > 0.5) return;
    const max = Math.max(0, viewport.scrollHeight - viewport.clientHeight);
    if (Math.abs(max - anchor.max) > 0.5) return;
    const next = measurePaperAnchor(anchor.widthOuter);
    if (next) paperAnchorRef.current = next;
  }

  async function perform(
    action: { page: number; mode: ActionMode },
    options: { silentResize?: { ratio: number; realignMark: boolean } } = {},
  ) {
    const session = sessionRef.current;
    if (!session) return;
    const gen = ++genRef.current;
    clearDeadline();
    busyRef.current = true;
    lastModeRef.current = action.mode;
    // One session has at most one in-flight render: retire and cancel the previous generation first.
    try { session.cancel(); } catch { /* session may already be gone */ }
    retryTargetRef.current = { page: action.page, mode: action.mode };
    if (!options.silentResize) {
      setInvalid(false);
      setPhase({ kind: 'loading', page: action.page, mode: action.mode, hint: action.mode === 'open' && request.location.kind === 'known' });
    }
    deadlineRef.current = setTimeout(() => {
      if (genRef.current !== gen) return;
      genRef.current += 1;
      clearDeadline();
      busyRef.current = false;
      try { session.cancel(); } catch { /* session may already be gone */ }
      void session.dispose();
      if (sessionRef.current === session) sessionRef.current = openPdf(request.sourceId);
      setPhase({ kind: 'error', page: action.page, mode: action.mode });
    }, actionDeadlineMs());

    try {
      let committed: {
        numPages: number;
        outer: number;
        canvas: HTMLCanvasElement;
        textLayer: HTMLDivElement;
        runs: TextRun[];
        textDivs: HTMLSpanElement[];
      } | null = null;
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const info = await session.open();
        if (genRef.current !== gen) return;
        if (request.location.kind === 'known' && action.mode === 'open' && request.location.page > info.numPages) {
          throw new Error('citation page out of range');
        }
        if (action.page < 1 || action.page > info.numPages) throw new Error('page out of range');
        const viewport = viewportRef.current;
        const outer = viewport ? measurePaperWidth(viewport) : 610;
        const inner = Math.max(40, (outer || 610) - 2);
        const canvas = document.createElement('canvas');
        const textLayer = document.createElement('div');
        textLayer.className = styles.textLayer;
        const rendered = await session.renderPage(action.page, { canvas, textLayer, width: inner });
        if (genRef.current !== gen) return;
        const latest = viewportRef.current ? measurePaperWidth(viewportRef.current) : outer;
        if (Math.abs(latest - outer) > 0.5) continue;
        committed = { numPages: info.numPages, outer, canvas, textLayer, runs: rendered.runs, textDivs: rendered.textDivs };
        break;
      }
      if (!committed) throw new Error('layout width did not settle');
      if (genRef.current !== gen) return;
      const known = request.location.kind === 'known';
      let match: MatchRange[] | null = null;
      if (citationPage !== null && action.page === citationPage && request.quote.verified) {
        match = matchQuote(committed.runs, request.quote, request.location);
        if (match) {
          const usable = match.every((range) => {
            const div = committed!.textDivs[range.runIndex];
            const text = div?.textContent ?? '';
            return range.end > range.start && range.start >= 0 && range.end <= text.length;
          });
          if (!usable) match = null;
        }
      }
      clearDeadline();
      busyRef.current = false;
      if (!options.silentResize) setInvalid(false);
      if (!options.silentResize) setDraft(String(action.page));
      if (options.silentResize) {
        scrollPlanRef.current = {
          kind: 'resize',
          ratio: options.silentResize.ratio,
          realignMark: options.silentResize.realignMark && match !== null,
        };
      } else {
        scrollPlanRef.current = { kind: 'page', page: action.page };
      }
      setPhase({
        kind: 'ready',
        page: action.page,
        numPages: committed.numPages,
        widthOuter: committed.outer,
        canvas: committed.canvas,
        textLayer: committed.textLayer,
        runs: committed.runs,
        textDivs: committed.textDivs,
        match,
        browse: !known,
      });
    } catch {
      if (genRef.current !== gen) return;
      clearDeadline();
      busyRef.current = false;
      setPhase({ kind: 'error', page: action.page, mode: action.mode });
    }
  }

  function handleResize(newOuter: number) {
    const current = phaseRef.current;
    if (current.kind !== 'ready') return;
    const viewport = viewportRef.current;
    if (!viewport) return;
    const anchor = paperAnchorRef.current ?? measurePaperAnchor(current.widthOuter);
    if (!anchor) return;
    const measuredOuter = newOuter > 0 ? newOuter : measurePaperWidth(viewport);
    if (Math.abs(measuredOuter - anchor.widthOuter) < 0.5) {
      const currentMax = Math.max(0, viewport.scrollHeight - viewport.clientHeight);
      if (Math.abs(currentMax - anchor.max) < 0.5) return;
      const ratio = anchor.max > 0 ? anchor.scrollTop / anchor.max : 0;
      const realign = anchor.inReading && Boolean(quoteRef.current) && current.match !== null;
      if (realign) applyQuoteIntoView();
      else viewport.scrollTop = Math.max(0, Math.min(currentMax, ratio * currentMax));
      paperAnchorRef.current = measurePaperAnchor(anchor.widthOuter);
      return;
    }
    const ratio = anchor.max > 0 ? anchor.scrollTop / anchor.max : 0;
    const realignMark = anchor.inReading && current.match !== null;
    void perform({ page: current.page, mode: lastModeRef.current }, { silentResize: { ratio, realignMark } });
  }
  const handleResizeRef = useRef(handleResize);

  useLayoutEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    closeRequestRef.current = onRequestClose;
  }, [onRequestClose]);

  useEffect(() => {
    handleResizeRef.current = handleResize;
  });

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const onScroll = () => updatePaperAnchorFromScroll();
    viewport.addEventListener('scroll', onScroll, { passive: true });
    return () => viewport.removeEventListener('scroll', onScroll);
    // updatePaperAnchorFromScroll reads refs only; the listener stays stable for the mounted viewport.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    const session = openPdf(request.sourceId);
    sessionRef.current = session;
    queueMicrotask(() => {
      if (mountedRef.current && sessionRef.current === session) {
        void perform({ page: targetPage(request), mode: 'open' });
      }
    });
    return () => {
      mountedRef.current = false;
      genRef.current += 1;
      clearDeadline();
      busyRef.current = false;
      const current = sessionRef.current;
      sessionRef.current = null;
      if (current) {
        current.cancel();
        void current.dispose();
      }
    };
    // The parent keys this component by session id; request is fixed for its lifetime.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useLayoutEffect(() => {
    closeRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport || typeof ResizeObserver === 'undefined') return;
    let frame = 0;
    const observer = new ResizeObserver(() => {
      if (frame) cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        frame = 0;
        const node = viewportRef.current;
        if (!node) return;
        const width = measurePaperWidth(node);
        if (width > 0) handleResizeRef.current(width);
      });
    });
    observer.observe(viewport);
    return () => {
      observer.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  useEffect(() => {
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const panel = panelRef.current;
      if (!panel) return;
      const active = document.activeElement as HTMLElement | null;
      const dialogs = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"]'));
      const hasPriorityDialog = dialogs.some((dialog) => {
        if (dialog === panel || panel.contains(dialog) || dialog.contains(panel)) return false;
        const visible = dialog.getClientRects().length > 0 && getComputedStyle(dialog).visibility !== 'hidden';
        return visible && (!active || dialog.contains(active) || true);
      });
      if (hasPriorityDialog) return;
      const app = document.querySelector<HTMLElement>('[data-testid="sh-app"]');
      const main = document.querySelector<HTMLElement>('[data-testid="sh-main"]');
      const ownsFocus = !active || active === document.body || panel.contains(active) || Boolean(app?.contains(active) && (main?.contains(active) || true));
      if (!ownsFocus) return;
      event.preventDefault();
      closeRequestRef.current();
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  useLayoutEffect(() => {
    if (phase.kind !== 'ready') {
      quoteRef.current = null;
      paperAnchorRef.current = null;
      if (phase.kind === 'error') {
        if (retryAutoFocusRef.current) {
          if (document.activeElement === titleRef.current) {
            panelRef.current?.querySelector<HTMLButtonElement>('[data-testid="pd-retry"]')?.focus({ preventScroll: true });
          }
          retryAutoFocusRef.current = false;
        }
        pendingNavFocusRef.current = null;
        headingAutoFocusRef.current = false;
      }
      return;
    }
    const paper = paperRef.current;
    const viewport = viewportRef.current;
    if (!paper || !viewport) return;

    paper.replaceChildren();
    quoteRef.current = null;
    paper.appendChild(phase.canvas);
    paper.appendChild(phase.textLayer);

    if (phase.match) {
      const rects: { left: number; top: number; width: number; height: number }[] = [];
      for (const range of phase.match) {
        const div = phase.textDivs[range.runIndex];
        const node = div?.firstChild;
        if (!div || !node || node.nodeType !== 3) continue;
        const length = node.textContent?.length ?? 0;
        const start = Math.max(0, Math.min(range.start, length));
        const end = Math.max(start, Math.min(range.end, length));
        if (end <= start) continue;
        const domRange = document.createRange();
        domRange.setStart(node, start);
        domRange.setEnd(node, end);
        for (const rect of Array.from(domRange.getClientRects())) {
          if (rect.width > 0 && rect.height > 0) rects.push({ left: rect.left, top: rect.top, width: rect.width, height: rect.height });
        }
      }
      if (rects.length > 0) {
        const paperRect = paper.getBoundingClientRect();
        const originX = paperRect.left + paper.clientLeft;
        const originY = paperRect.top + paper.clientTop;
        const left = Math.min(...rects.map((rect) => rect.left)) - originX;
        const top = Math.min(...rects.map((rect) => rect.top)) - originY;
        const right = Math.max(...rects.map((rect) => rect.left + rect.width)) - originX;
        const bottom = Math.max(...rects.map((rect) => rect.top + rect.height)) - originY;
        const wrapper = document.createElement('div');
        wrapper.setAttribute('data-testid', 'pd-quote');
        wrapper.setAttribute('data-match', 'unique');
        wrapper.setAttribute('aria-hidden', 'true');
        wrapper.className = styles.quote;
        wrapper.style.left = `${left}px`;
        wrapper.style.top = `${top}px`;
        wrapper.style.width = `${right - left}px`;
        wrapper.style.height = `${bottom - top}px`;
        for (const rect of rects) {
          const band = document.createElement('span');
          band.className = styles.highlight;
          band.style.left = `${rect.left - originX - left}px`;
          band.style.top = `${rect.top - originY - top + rect.height * 0.46}px`;
          band.style.width = `${rect.width}px`;
          band.style.height = `${rect.height * 0.54}px`;
          wrapper.appendChild(band);
        }
        paper.appendChild(wrapper);
        quoteRef.current = wrapper;
      } else {
        queueMicrotask(() => {
          if (!mountedRef.current) return;
          setPhase((previous) => (previous.kind === 'ready' && previous.match ? { ...previous, match: null } : previous));
        });
      }
    }

    const plan = scrollPlanRef.current;
    scrollPlanRef.current = null;
    if (plan?.kind === 'resize') {
      if (plan.realignMark && quoteRef.current) {
        applyQuoteIntoView();
      } else {
        const max = Math.max(0, viewport.scrollHeight - viewport.clientHeight);
        viewport.scrollTop = Math.max(0, Math.min(max, plan.ratio > 0 ? plan.ratio * max : 0));
      }
    } else {
      viewport.scrollTop = 0;
      if (quoteRef.current) applyQuoteIntoView();
    }
    paperAnchorRef.current = measurePaperAnchor(phase.widthOuter);

    if (pendingNavFocusRef.current) {
      const control = pendingNavFocusRef.current.control;
      const auto = headingAutoFocusRef.current && document.activeElement === titleRef.current;
      pendingNavFocusRef.current = null;
      headingAutoFocusRef.current = false;
      retryAutoFocusRef.current = false;
      if (auto) {
        let target: HTMLElement | null | undefined;
        if (control === 'prev') target = prevRef.current && !prevRef.current.disabled ? prevRef.current : inputRef.current;
        else if (control === 'next') target = nextRef.current && !nextRef.current.disabled ? nextRef.current : inputRef.current;
        else if (control === 'input') target = inputRef.current;
        else target = backRef.current ?? inputRef.current;
        target?.focus({ preventScroll: true });
      }
    } else {
      headingAutoFocusRef.current = false;
      retryAutoFocusRef.current = false;
    }

    const actualWidth = measurePaperWidth(viewport);
    if (actualWidth > 0 && Math.abs(actualWidth - phase.widthOuter) > 0.5) {
      window.setTimeout(() => {
        if (mountedRef.current) handleResizeRef.current(actualWidth);
      }, 0);
    }
  }, [phase]);

  function handleClose() {
    closeRequestRef.current();
  }

  function navigate(direction: 'prev' | 'next') {
    if (phase.kind !== 'ready') return;
    const target = phase.page + (direction === 'next' ? 1 : -1);
    if (target < 1 || target > phase.numPages) return;
    if (invalid) setInvalid(false);
    beginFocusTransfer(direction);
    void perform({ page: target, mode: 'later' });
  }

  function handleBack() {
    if (phase.kind !== 'ready' || citationPage === null) return;
    if (invalid) {
      setInvalid(false);
      setDraft(String(phase.page));
    }
    if (phase.page === citationPage) {
      applyQuoteIntoView();
      return;
    }
    beginFocusTransfer('back');
    void perform({ page: citationPage, mode: 'later' });
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (phase.kind !== 'ready') return;
    const raw = draft;
    const trimmed = raw.trim();
    const valid = /^[0-9]+$/.test(trimmed) && trimmed.length > 0 && trimmed.length <= 4;
    const parsed = valid ? Number(trimmed) : Number.NaN;
    if (!valid || !Number.isSafeInteger(parsed) || parsed < 1 || parsed > phase.numPages || String(raw).length > 4) {
      setInvalid(true);
      const input = inputRef.current;
      input?.focus({ preventScroll: true });
      input?.select();
      requestAnimationFrame(() => {
        if (!mountedRef.current) return;
        inputRef.current?.focus({ preventScroll: true });
        inputRef.current?.select();
      });
      return;
    }
    if (parsed === phase.page) {
      setInvalid(false);
      setDraft(String(parsed));
      inputRef.current?.focus({ preventScroll: true });
      return;
    }
    setInvalid(false);
    beginFocusTransfer('input');
    void perform({ page: parsed, mode: 'later' });
  }

  function handleRetry() {
    if (busyRef.current || phase.kind !== 'error' || !sessionRef.current) return;
    const target = retryTargetRef.current ?? { page: phase.page, mode: phase.mode };
    retryAutoFocusRef.current = true;
    headingAutoFocusRef.current = true;
    pendingNavFocusRef.current = null;
    focusTitle();
    void perform(target);
  }

  function onPanelKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (layout !== 'full' || event.key !== 'Tab') return;
    const panel = panelRef.current;
    if (!panel) return;
    const items = Array.from(panel.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), [tabindex="0"]'))
      .filter((item) => item.getAttribute('aria-hidden') !== 'true' && item.tabIndex !== -1);
    if (items.length === 0) return;
    const first = items[0]!;
    const last = items[items.length - 1]!;
    const active = document.activeElement as HTMLElement | null;
    if (!active || !items.includes(active)) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
      return;
    }
    if (event.shiftKey && active === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  }

  const ready = phase.kind === 'ready';
  const hasMark = ready && phase.match !== null;
  const browse = request.location.kind !== 'known';

  let statusText = '';
  let tone: '' | 'found' | 'invalid' = '';
  let showDot = false;
  if (invalid && ready) {
    statusText = t('lesson.pdf.statusInvalid', { total: phase.numPages, page: phase.page });
    tone = 'invalid';
    showDot = hasMark;
  } else if (phase.kind === 'loading') {
    statusText = phase.mode === 'open' && !browse ? t('lesson.pdf.statusOpen') : t('lesson.pdf.statusPageLoading');
  } else if (phase.kind === 'error') {
    statusText = t('lesson.pdf.statusError');
    tone = 'invalid';
  } else if (browse) {
    statusText = t('lesson.pdf.statusBrowse', { page: phase.page });
  } else if (hasMark) {
    statusText = t('lesson.pdf.statusFound', { page: phase.page });
    tone = 'found';
    showDot = true;
  } else if (phase.page === citationPage) {
    statusText = t('lesson.pdf.statusNoQuote', { page: phase.page });
  } else {
    statusText = t('lesson.pdf.statusOther', { page: phase.page, quotePage: citationPage ?? phase.page });
  }

  const panelAttrs = layout === 'full'
    ? { role: 'dialog' as const, 'aria-modal': true }
    : {};

  return (
    <aside
      ref={panelRef}
      className={`${styles.panel} ${layout === 'full' ? styles.full : ''}`}
      aria-label={t('lesson.pdf.title')}
      aria-busy={phase.kind === 'loading' ? true : undefined}
      data-testid="pd-panel"
      data-state={phase.kind}
      data-page={String(phase.page)}
      onKeyDown={onPanelKeyDown}
      {...panelAttrs}
    >
      <div className={styles.head} data-testid="pd-head">
        <div className={styles.headText}>
          <span className={styles.eyebrow}>{t('lesson.pdf.title')}</span>
          <h2 ref={titleRef} id={titleId} className={styles.title} tabIndex={-1} title={request.title} data-testid="pd-title">{request.title}</h2>
        </div>
        <button ref={closeRef} type="button" className={styles.icon}
          aria-label={layout === 'full' ? t('lesson.pdf.returnCourse') : t('lesson.pdf.close')}
          data-testid="pd-close" onClick={handleClose}><CloseGlyph /></button>
      </div>
      <div className={styles.toolbar} data-testid="pd-toolbar">
        <form className={styles.nav} aria-label={t('lesson.pdf.nav')} data-testid="pd-nav" onSubmit={handleSubmit}>
          <button ref={prevRef} type="button" className={styles.icon} aria-label={t('lesson.pdf.previous')}
            data-testid="pd-prev" disabled={!ready || phase.page <= 1} onClick={() => navigate('prev')}><Chevron direction="prev" /></button>
          <span className={styles.pageField}>
            <input ref={inputRef} className={styles.pageInput} type="text" inputMode="numeric" maxLength={4}
              aria-label={t('lesson.pdf.pageInput')} aria-describedby={statusId} data-testid="pd-page"
              value={ready ? draft : ''} placeholder="—" disabled={!ready}
              aria-invalid={ready && invalid ? 'true' : undefined}
              onChange={(event) => setDraft(event.target.value.slice(0, 4))} />
          </span>
          <span className={styles.total} data-testid="pd-total">{ready ? t('lesson.pdf.pageCount', { total: phase.numPages }) : ''}</span>
          <button ref={nextRef} type="button" className={styles.icon} aria-label={t('lesson.pdf.next')}
            data-testid="pd-next" disabled={!ready || phase.page >= phase.numPages} onClick={() => navigate('next')}><Chevron direction="next" /></button>
        </form>
        {ready && citationPage !== null ? <button ref={backRef} type="button" className={`${styles.link} ${styles.back}`}
          data-testid="pd-back" onClick={handleBack}>{t('lesson.pdf.returnQuote')}</button> : null}
      </div>
      <div className={styles.status} id={statusId} role="status" aria-live="polite"
        data-testid="pd-status" data-tone={tone}>
        {showDot ? <span className={styles.cue} aria-hidden="true" /> : null}
        {statusText}
      </div>
      <div ref={viewportRef} className={styles.viewport} tabIndex={0} aria-label={t('lesson.pdf.viewport')} data-testid="pd-viewport">
        {phase.kind === 'loading' ? (
          <div className={styles.empty} data-testid="pd-loading">
            <span className={styles.spinner} aria-hidden="true" />
            <strong>{phase.mode === 'open' ? t('lesson.pdf.opening') : t('lesson.pdf.loadingPage', { page: phase.page })}</strong>
            {phase.mode === 'open' && phase.hint ? <p>{t('lesson.pdf.openHint')}</p> : null}
          </div>
        ) : phase.kind === 'error' ? (
          <div className={styles.empty} data-testid="pd-error">
            <strong>{t('lesson.pdf.openError')}</strong>
            <p>{t('lesson.pdf.errorHint')}</p>
            <button type="button" className={styles.retry} data-testid="pd-retry" onClick={handleRetry}>{t('lesson.pdf.retry')}</button>
          </div>
        ) : (
          <article ref={paperRef} className={styles.paper} data-testid="pd-paper" data-page={String(phase.page)}
            aria-label={t('lesson.pdf.paperPage', { page: phase.page })} />
        )}
      </div>
    </aside>
  );
}
