'use client';

import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { t } from '@/copy/zh-CN';
import styles from './SettingsScreen.module.css';

export type ExportKind = 'backup' | 'csv';
export type ExportPhase = 'entry' | 'busy' | 'done' | 'fail';

export type ExportRequester = (kind: ExportKind, signal: AbortSignal) => Promise<Response>;

export interface ExportSectionProps {
  requestExport?: ExportRequester;
}

interface ExportUiState {
  phase: ExportPhase;
  kind?: ExportKind;
}

interface ActiveExport {
  generation: number;
  kind: ExportKind;
  controller: AbortController;
  initiatorHadFocus: boolean;
  independent: boolean;
  abortTimer: ReturnType<typeof setTimeout> | null;
  cleanup: () => void;
}

interface PendingFocus {
  generation: number;
  outcome: 'done' | 'fail';
  kind: ExportKind;
  initiatorHadFocus: boolean;
  independent: boolean;
}

const CLIENT_ABORT_MS = 65_000;
const BACKUP_MIME = 'application/zip';
const CSV_MIME = 'text/csv; charset=utf-8';
const BACKUP_NAME = /^shixi-backup-\d{8}T\d{6}Z\.zip$/;
const ANKI_NAME = /^shixi-anki-\d{8}T\d{6}Z\.csv$/;

function defaultRequestExport(kind: ExportKind, signal: AbortSignal): Promise<Response> {
  return fetch(`/api/exports/${kind}`, {
    method: 'POST',
    headers: { 'X-Shixi-Export': '1' },
    cache: 'no-store',
    signal,
  });
}

function hex(bytes: Uint8Array): string {
  let value = '';
  for (const byte of bytes) value += byte.toString(16).padStart(2, '0');
  return value;
}

async function readVerifiedFile(response: Response, kind: ExportKind): Promise<{
  bytes: ArrayBuffer;
  mime: string;
  filename: string;
}> {
  if (response.status !== 200) throw new Error('status');
  const mime = kind === 'backup' ? BACKUP_MIME : CSV_MIME;
  const contentType = response.headers.get('content-type');
  if (contentType === null || contentType.trim().toLowerCase() !== mime) throw new Error('mime');
  const disposition = response.headers.get('content-disposition')?.trim() ?? '';
  const match = /^attachment;\s*filename="([^"]+)"$/.exec(disposition);
  if (!match) throw new Error('attachment');
  const filename = match[1]!;
  if (!(kind === 'backup' ? BACKUP_NAME : ANKI_NAME).test(filename)) throw new Error('filename');
  const bytesHeader = response.headers.get('x-shixi-bytes');
  if (bytesHeader === null || !/^[1-9][0-9]*$/.test(bytesHeader)) throw new Error('bytes');
  const expectedBytes = Number(bytesHeader);
  if (!Number.isSafeInteger(expectedBytes)) throw new Error('bytes');
  const digestHeader = response.headers.get('x-shixi-sha256');
  if (digestHeader === null || !/^[0-9a-f]{64}$/.test(digestHeader)) throw new Error('digest');
  const buffer = await response.arrayBuffer();
  if (buffer.byteLength === 0 || buffer.byteLength !== expectedBytes) throw new Error('length');
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error('crypto');
  const actualDigest = hex(new Uint8Array(await subtle.digest('SHA-256', buffer)));
  if (actualDigest !== digestHeader) throw new Error('digest');
  return { bytes: buffer, mime, filename };
}

export function ExportSection({ requestExport = defaultRequestExport }: ExportSectionProps) {
  const [state, setState] = useState<ExportUiState>({ phase: 'entry' });
  const activeVisit = useRef(true);
  const generation = useRef(0);
  const currentRequest = useRef<ActiveExport | null>(null);
  const pendingFocus = useRef<PendingFocus | null>(null);
  const pendingUrls = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const backupRef = useRef<HTMLButtonElement | null>(null);
  const ankiRef = useRef<HTMLButtonElement | null>(null);
  const retryRef = useRef<HTMLButtonElement | null>(null);
  const requestExportRef = useRef(requestExport);
  const heldKeys = useRef<Map<string, boolean>>(new Map());

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      if (!heldKeys.current.has(event.key)) heldKeys.current.set(event.key, false);
    };
    const handleKeyUp = (event: KeyboardEvent) => {
      heldKeys.current.delete(event.key);
    };
    const handleWindowBlur = () => {
      heldKeys.current.clear();
    };
    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('keyup', handleKeyUp, true);
    window.addEventListener('blur', handleWindowBlur);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('keyup', handleKeyUp, true);
      window.removeEventListener('blur', handleWindowBlur);
    };
  }, []);

  useEffect(() => {
    requestExportRef.current = requestExport;
  }, [requestExport]);

  function activationBlocked(event: MouseEvent<HTMLButtonElement>): boolean {
    if (event.detail > 1) return true;
    if (event.detail !== 0) return false;
    if (heldKeys.current.size === 0) return false;
    for (const [key, used] of heldKeys.current) {
      if (!used) {
        heldKeys.current.set(key, true);
        return false;
      }
    }
    return true;
  }

  function revokePendingUrls(): void {
    for (const [url, timer] of pendingUrls.current) {
      clearTimeout(timer);
      URL.revokeObjectURL(url);
    }
    pendingUrls.current.clear();
  }

  function scheduleRevoke(url: string): void {
    const timer = setTimeout(() => {
      pendingUrls.current.delete(url);
      URL.revokeObjectURL(url);
    }, 0);
    pendingUrls.current.set(url, timer);
  }

  function invalidateVisit(reset: boolean): void {
    generation.current += 1;
    const request = currentRequest.current;
    if (request) {
      currentRequest.current = null;
      request.cleanup();
      request.controller.abort();
    }
    pendingFocus.current = null;
    if (reset) {
      setState({ phase: 'entry' });
    }
  }

  useEffect(() => {
    activeVisit.current = true;
    const handlePageHide = () => {
      activeVisit.current = false;
      revokePendingUrls();
      invalidateVisit(false);
    };
    const handlePageShow = (event: PageTransitionEvent) => {
      activeVisit.current = true;
      if (event.persisted) {
        revokePendingUrls();
        invalidateVisit(true);
      }
    };
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('pageshow', handlePageShow);
    return () => {
      activeVisit.current = false;
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('pageshow', handlePageShow);
      revokePendingUrls();
      invalidateVisit(false);
    };
    // Lifecycle listeners are installed once for this visit.
  }, []);

  useEffect(() => {
    const focus = pendingFocus.current;
    if (!focus) return;
    pendingFocus.current = null;
    if (!activeVisit.current || focus.generation !== generation.current) return;
    if (state.phase !== focus.outcome || state.kind !== focus.kind) return;
    if (!focus.initiatorHadFocus || focus.independent) return;
    const active = document.activeElement;
    const lost = active === null || active === document.body || active === document.documentElement;
    if (!lost) return;
    if (typeof document.hasFocus === 'function' && !document.hasFocus()) return;
    const target = state.phase === 'done'
      ? (state.kind === 'backup' ? backupRef.current : ankiRef.current)
      : retryRef.current;
    if (!target || target.disabled || target.hidden) return;
    target.focus();
  }, [state]);

  function isCurrent(request: ActiveExport): boolean {
    return activeVisit.current
      && request.generation === generation.current
      && currentRequest.current === request;
  }

  function handoff(bytes: ArrayBuffer, mime: string, filename: string): void {
    const blob = new Blob([bytes], { type: mime });
    let url: string | null = null;
    try {
      url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      anchor.style.display = 'none';
      document.body.appendChild(anchor);
      try {
        anchor.click();
      } finally {
        anchor.remove();
      }
      scheduleRevoke(url);
      url = null;
    } finally {
      if (url !== null) URL.revokeObjectURL(url);
    }
  }

  function settleDone(request: ActiveExport): void {
    pendingFocus.current = {
      generation: request.generation,
      outcome: 'done',
      kind: request.kind,
      initiatorHadFocus: request.initiatorHadFocus,
      independent: request.independent,
    };
    const next: ExportUiState = { phase: 'done', kind: request.kind };
    setState(next);
  }

  function settleFail(request: ActiveExport): void {
    pendingFocus.current = {
      generation: request.generation,
      outcome: 'fail',
      kind: request.kind,
      initiatorHadFocus: request.initiatorHadFocus,
      independent: request.independent,
    };
    const next: ExportUiState = { phase: 'fail', kind: request.kind };
    setState(next);
  }

  function startExport(kind: ExportKind, trigger: HTMLButtonElement | null): void {
    if (!activeVisit.current || currentRequest.current !== null) return;
    const generationId = generation.current + 1;
    generation.current = generationId;
    pendingFocus.current = null;
    const controller = new AbortController();
    const initiatorHadFocus = trigger !== null && document.activeElement === trigger;
    const markIndependent = () => {
      request.independent = true;
    };
    const handlePointer = () => markIndependent();
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Tab') markIndependent();
    };
    const handleFocusIn = (event: FocusEvent) => {
      const target = event.target;
      if (target !== document.body && target !== document.documentElement) markIndependent();
    };
    const abortTimer = setTimeout(() => controller.abort(), CLIENT_ABORT_MS);
    const request: ActiveExport = {
      generation: generationId,
      kind,
      controller,
      initiatorHadFocus,
      independent: false,
      abortTimer,
      cleanup: () => {
        if (request.abortTimer !== null) {
          clearTimeout(request.abortTimer);
          request.abortTimer = null;
        }
        document.removeEventListener('pointerdown', handlePointer, true);
        document.removeEventListener('keydown', handleKey, true);
        document.removeEventListener('focusin', handleFocusIn, true);
      },
    };
    document.addEventListener('pointerdown', handlePointer, true);
    document.addEventListener('keydown', handleKey, true);
    document.addEventListener('focusin', handleFocusIn, true);
    currentRequest.current = request;
    const busyState: ExportUiState = { phase: 'busy', kind };
    setState(busyState);

    void (async () => {
      try {
        const response = await requestExportRef.current(kind, controller.signal);
        if (!isCurrent(request)) return;
        const verified = await readVerifiedFile(response, kind);
        if (!isCurrent(request)) return;
        if (controller.signal.aborted) throw new Error('aborted');
        handoff(verified.bytes, verified.mime, verified.filename);
        if (!isCurrent(request)) return;
        settleDone(request);
      } catch {
        if (!isCurrent(request)) return;
        settleFail(request);
      } finally {
        request.cleanup();
        if (currentRequest.current === request) currentRequest.current = null;
      }
    })();
  }

  const busy = state.phase === 'busy';
  const busyKind = busy ? state.kind : undefined;
  const statusKind = state.phase === 'entry' ? undefined : state.kind;
  const fileKey = statusKind === 'backup' ? 'export.backup.file' : statusKind === 'csv' ? 'export.anki.file' : undefined;
  const statusClass = state.phase === 'done'
    ? `${styles.exportStatus} ${styles.good}`
    : state.phase === 'fail'
      ? `${styles.exportStatus} ${styles.err}`
      : styles.exportStatus;
  let statusTitle = '';
  let statusDetail = '';
  if (state.phase === 'busy' && fileKey) {
    statusTitle = t('export.busy.title');
    statusDetail = t('export.busy.detail', { file: t(fileKey) });
  } else if (state.phase === 'done' && fileKey) {
    statusTitle = t('export.done.title');
    statusDetail = t('export.done.detail', { file: t(fileKey) });
  } else if (state.phase === 'fail' && fileKey) {
    statusTitle = t('export.fail.title');
    statusDetail = t('export.fail.detail', { file: t(fileKey) });
  }

  return <section className={styles.section} data-testid="ex-section" aria-labelledby="exportTitle">
    <h2 id="exportTitle" className={`${styles.sectionTitle} ${styles.exportTitle}`} data-testid="ex-title">
      {t('export.title')}
    </h2>
    <div className={styles.exportBlock}>
      <div className={styles.row}>
        <div>
          <div className={styles.label} data-testid="ex-backup-title">{t('export.backup.title')}</div>
          <p className={styles.note} data-testid="ex-backup-desc">{t('export.backup.desc')}</p>
        </div>
        <div className={styles.exportButtons}>
          <button
            ref={backupRef}
            type="button"
            className={`${styles.ghost} ${styles.exportButton}`}
            data-testid="ex-backup"
            disabled={busy}
            aria-busy={busyKind === 'backup' ? 'true' : 'false'}
            onClick={event => {
              if (!activationBlocked(event)) startExport('backup', event.currentTarget);
            }}
          >{t(busyKind === 'backup' ? 'export.busy.action' : 'export.backup.action')}</button>
        </div>
      </div>
      <div className={styles.row}>
        <div>
          <div className={styles.label} data-testid="ex-anki-title">{t('export.anki.title')}</div>
          <p className={styles.note} data-testid="ex-anki-desc">{t('export.anki.desc')}</p>
        </div>
        <div className={styles.exportButtons}>
          <button
            ref={ankiRef}
            type="button"
            className={`${styles.ghost} ${styles.exportButton}`}
            data-testid="ex-anki"
            disabled={busy}
            aria-busy={busyKind === 'csv' ? 'true' : 'false'}
            onClick={event => {
              if (!activationBlocked(event)) startExport('csv', event.currentTarget);
            }}
          >{t(busyKind === 'csv' ? 'export.busy.action' : 'export.anki.action')}</button>
        </div>
      </div>
      <div className={styles.exportResult}>
        <div
          className={statusClass}
          role="status"
          aria-live="polite"
          aria-atomic="true"
          data-testid="ex-status"
          hidden={state.phase === 'entry'}
        >{statusTitle ? <><strong>{statusTitle}</strong>{statusDetail}</> : null}</div>
        <button
          ref={retryRef}
          type="button"
          className={`${styles.ghost} ${styles.exportRetry}`}
          data-testid="ex-retry"
          hidden={state.phase !== 'fail'}
          onClick={event => {
            if (state.phase === 'fail' && state.kind && !activationBlocked(event)) {
              startExport(state.kind, event.currentTarget);
            }
          }}
        >{t('export.retry')}</button>
      </div>
      <p className={`${styles.note} ${styles.privacy}`} data-testid="ex-privacy">{t('export.privacy')}</p>
    </div>
  </section>;
}

