import { createHash } from 'node:crypto';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/copy/zh-CN';
import { DEFAULT_SETTINGS, type SettingsPatchInput } from '@/lib/settings/schema';
import { fixtureView } from '@/lib/view/fixture';
import type { SettingsActionResult, SettingsResetResult } from '@/app/actions/settings';
import { ExportSection, type ExportKind } from './ExportSection';
import { SettingsScreen } from './SettingsScreen';

vi.mock('@/app/actions/settings', () => ({
  saveSettingsAction: vi.fn(),
  resetSettingsAction: vi.fn(),
}));

const BASE_STOPS = [
  'st-theme-system', 'st-theme-light', 'st-theme-dark',
  'st-scale-standard', 'st-scale-medium', 'st-scale-large',
  'st-daily-minus', 'st-daily-new', 'st-daily-plus',
  'st-interval-60', 'st-interval-120', 'st-interval-240', 'st-interval-365',
  'st-model-id', 'st-model-fetch', 'st-model-select',
];

const EX_IDS = [
  'ex-section', 'ex-title', 'ex-backup-title', 'ex-backup-desc', 'ex-backup',
  'ex-anki-title', 'ex-anki-desc', 'ex-anki', 'ex-status', 'ex-retry', 'ex-privacy',
];

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function signedResponse(
  kind: ExportKind,
  bytes: Uint8Array = new Uint8Array([80, 75, 3, 4]),
  overrides: Record<string, string | null> = {},
  status = 200,
): Response {
  const backup = kind === 'backup';
  const digest = createHash('sha256').update(Buffer.from(bytes)).digest('hex');
  const headers: Record<string, string> = {
    'Content-Type': backup ? 'application/zip' : 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="${backup ? 'shixi-backup-20261217T000000Z.zip' : 'shixi-anki-20261217T000000Z.csv'}"`,
    'X-Shixi-Bytes': String(bytes.byteLength),
    'X-Shixi-SHA256': digest,
    'Cache-Control': 'private, no-store, no-transform',
    'X-Content-Type-Options': 'nosniff',
  };
  for (const [key, value] of Object.entries(overrides)) {
    if (value === null) delete headers[key];
    else headers[key] = value;
  }
  return new Response(bytes as BodyInit, { status, headers });
}

function stubDownloads() {
  const created: { blob: Blob | undefined; url: string }[] = [];
  const revoked: string[] = [];
  const clicks: { href: string; download: string; anchorsInDocument: number }[] = [];
  const create = vi.spyOn(URL, 'createObjectURL').mockImplementation((object) => {
    const url = `blob:p1-07-${created.length + 1}`;
    created.push({ blob: object as Blob, url });
    return url;
  });
  const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation((url) => {
    revoked.push(String(url));
  });
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    clicks.push({
      href: this.href,
      download: this.download,
      anchorsInDocument: document.querySelectorAll('a[download]').length,
    });
  });
  return {
    created,
    revoked,
    clicks,
    restore: () => {
      create.mockRestore();
      revoke.mockRestore();
      click.mockRestore();
    },
  };
}

function tabStops(root: ParentNode = document.body): string[] {
  return Array.from(root.querySelectorAll<HTMLElement>('button, input, select'))
    .filter(element => element.tabIndex >= 0 && !element.hasAttribute('disabled') && !element.closest('[hidden]'))
    .map(element => element.dataset.testid ?? '');
}

function defaultView() {
  return fixtureView('settings-default').settings!;
}

function renderSettings(requestExport?: (kind: ExportKind, signal: AbortSignal) => Promise<Response>) {
  const view = defaultView();
  const saveAction = vi.fn(async (patch: SettingsPatchInput): Promise<SettingsActionResult> => ({
    ok: true,
    settings: {
      ...DEFAULT_SETTINGS,
      theme: (patch.theme as typeof DEFAULT_SETTINGS.theme | undefined) ?? DEFAULT_SETTINGS.theme,
      fontScale: (patch.fontScale as typeof DEFAULT_SETTINGS.fontScale | undefined) ?? DEFAULT_SETTINGS.fontScale,
      effectiveModelId: 'group/token-plan',
    },
  }));
  const resetAction = vi.fn(async (): Promise<SettingsResetResult> => ({
    ok: true, settings: { ...DEFAULT_SETTINGS, effectiveModelId: 'group/token-plan' },
  }));
  const fetchModels = vi.fn(async () => ({ ok: false }));
  const utils = render(<SettingsScreen view={view} saveAction={saveAction} resetAction={resetAction}
    fetchModels={fetchModels} requestExport={requestExport} />);
  return { ...utils, view, saveAction, resetAction, fetchModels };
}

function renderProbe(requestExport: (kind: ExportKind, signal: AbortSignal) => Promise<Response>) {
  return render(
    <div>
      <ExportSection requestExport={requestExport} />
      <button type="button" data-testid="other-control">other</button>
    </div>,
  );
}

const focusFallback = { enabled: true };
let focusObserver: MutationObserver | null = null;

beforeEach(() => {
  focusFallback.enabled = true;
  focusObserver = new MutationObserver((records) => {
    if (!focusFallback.enabled) return;
    for (const record of records) {
      const target = record.target;
      if (!(target instanceof HTMLElement)) continue;
      if ((target.hasAttribute('disabled') || target.hasAttribute('hidden')) && document.activeElement === target) {
        target.blur();
      }
    }
  });
  focusObserver.observe(document.body, { attributes: true, subtree: true, attributeFilter: ['disabled', 'hidden'] });
});

afterEach(() => {
  focusObserver?.disconnect();
  focusObserver = null;
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('P1-07 export section structure (S-01–S-04, SPEC §4/§7.1/§7.2)', () => {
  it('S-01 appears after Model and before Reset with the exact hooks, order and no extra testids', () => {
    renderSettings(vi.fn());
    const model = screen.getByTestId('st-sec-model');
    const section = screen.getByTestId('ex-section');
    const footer = screen.getByTestId('st-footer');
    expect(model.compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(section.compareDocumentPosition(footer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getAllByTestId('st-sec-title').map(el => el.textContent)).toEqual([
      t('settings.appearance.title'), t('settings.review.title'), t('settings.model.title'),
    ]);
    const ids = [section, ...Array.from(section.querySelectorAll<HTMLElement>('[data-testid]'))]
      .map(el => el.dataset.testid);
    expect(ids).toEqual(EX_IDS);
    expect(new Set(ids).size).toBe(11);
    expect(section).toHaveAttribute('aria-labelledby', 'exportTitle');
    expect(screen.getByTestId('ex-title')).toHaveAttribute('id', 'exportTitle');
    expect(screen.getByTestId('ex-section').querySelector('svg, img')).toBeNull();
    expect(screen.getByTestId('ex-section').querySelector('[role="alert"]')).toBeNull();
  });

  it('S-02 idle has an empty hidden status and a hidden Retry that is not in the Tab order', async () => {
    const user = userEvent.setup();
    renderProbe(vi.fn());
    const status = screen.getByTestId('ex-status');
    expect(status).toHaveAttribute('role', 'status');
    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(status).toHaveAttribute('aria-atomic', 'true');
    expect(status.textContent).toBe('');
    expect(status).not.toBeVisible();
    const retry = screen.getByTestId('ex-retry');
    expect(retry.tagName).toBe('BUTTON');
    expect(retry).toHaveAttribute('type', 'button');
    expect(retry).toHaveTextContent(t('export.retry'));
    expect(retry).toHaveAttribute('hidden');
    expect(retry).not.toBeVisible();
    expect(screen.getByTestId('ex-backup')).toHaveAttribute('type', 'button');
    expect(screen.getByTestId('ex-anki')).toHaveAttribute('type', 'button');
    const seen: string[] = [];
    (document.activeElement as HTMLElement | null)?.blur();
    for (let index = 0; index < 3; index += 1) {
      await user.tab();
      seen.push((document.activeElement as HTMLElement).dataset.testid ?? '');
    }
    expect(seen).toEqual(['ex-backup', 'ex-anki', 'other-control']);
    expect(seen).not.toContain('ex-retry');
  });

  it('S-04 renders the exact labels, helper copy, actions and privacy with no toast or extra control', () => {
    renderProbe(vi.fn());
    const section = screen.getByTestId('ex-section');
    expect(screen.getByTestId('ex-title')).toHaveTextContent(t('export.title'));
    expect(screen.getByTestId('ex-backup-title')).toHaveTextContent(t('export.backup.title'));
    expect(screen.getByTestId('ex-backup-desc')).toHaveTextContent(t('export.backup.desc'));
    expect(screen.getByTestId('ex-backup')).toHaveTextContent(t('export.backup.action'));
    expect(screen.getByTestId('ex-anki-title')).toHaveTextContent(t('export.anki.title'));
    expect(screen.getByTestId('ex-anki-desc')).toHaveTextContent(t('export.anki.desc'));
    expect(screen.getByTestId('ex-anki')).toHaveTextContent(t('export.anki.action'));
    expect(screen.getByTestId('ex-privacy')).toHaveTextContent(t('export.privacy'));
    expect(section.querySelectorAll('button')).toHaveLength(3);
    expect(section.querySelectorAll('[role="status"]')).toHaveLength(1);
    expect(screen.queryByRole('dialog')).toBeNull();
    const text = section.textContent ?? '';
    expect(text).not.toContain('{{');
  });
});

describe('P1-07 export behaviour (B-01–B-04, SPEC §2/§5/§7.3)', () => {
  it('B-01 backup click enters busy immediately, disables both actions and downloads exactly once on success', async () => {
    const restored = stubDownloads();
    try {
      const pending = deferred<Response>();
      const requestExport = vi.fn((kind: ExportKind, signal: AbortSignal) => {
        expect(kind).toBe('backup');
        expect(signal).toBeInstanceOf(AbortSignal);
        return pending.promise;
      });
      renderProbe(requestExport);
      const backup = screen.getByTestId('ex-backup');
      const anki = screen.getByTestId('ex-anki');
      await userEvent.setup().click(backup);
      expect(requestExport).toHaveBeenCalledTimes(1);
      expect(backup).toBeDisabled();
      expect(anki).toBeDisabled();
      expect(backup).toHaveTextContent(t('export.busy.action'));
      expect(anki).toHaveTextContent(t('export.anki.action'));
      expect(backup).toHaveAttribute('aria-busy', 'true');
      expect(anki).not.toHaveAttribute('aria-busy', 'true');
      const status = screen.getByTestId('ex-status');
      expect(status).toBeVisible();
      expect(status).toHaveTextContent(t('export.busy.title'));
      expect(status).toHaveTextContent(t('export.busy.detail', { file: t('export.backup.file') }));
      expect(screen.getByTestId('ex-retry')).toHaveAttribute('hidden');

      await act(async () => {
        pending.resolve(signedResponse('backup', new Uint8Array([80, 75, 3, 4, 5])));
      });
      await waitFor(() => expect(status).toHaveTextContent(t('export.done.title')));
      expect(status).toHaveTextContent(t('export.done.detail', { file: t('export.backup.file') }));
      expect(status).toBeVisible();
      expect(backup).not.toBeDisabled();
      expect(anki).not.toBeDisabled();
      expect(backup).toHaveTextContent(t('export.backup.action'));
      expect(backup).not.toHaveAttribute('aria-busy', 'true');
      expect(anki).not.toHaveAttribute('aria-busy', 'true');
      expect(screen.getByTestId('ex-retry')).toHaveAttribute('hidden');
      expect(restored.created).toHaveLength(1);
      expect(restored.created[0].blob).toBeInstanceOf(Blob);
      expect(restored.created[0].blob?.type).toBe('application/zip');
      expect(restored.created[0].blob?.size).toBe(5);
      expect(restored.clicks).toHaveLength(1);
      expect(restored.clicks[0].download).toBe('shixi-backup-20261217T000000Z.zip');
      expect(restored.clicks[0].href).toBe(restored.created[0].url);
      expect(document.querySelectorAll('a[download]')).toHaveLength(0);
      await waitFor(() => expect(restored.revoked).toEqual([restored.created[0].url]));
    } finally {
      restored.restore();
    }
  });

  it('B-02 CSV click starts a csv request only and hands off one CSV download', async () => {
    const restored = stubDownloads();
    try {
      const requestExport = vi.fn(async (kind: ExportKind) => {
        expect(kind).toBe('csv');
        return signedResponse('csv', new TextEncoder().encode('#separator:Comma\r\n#html:false\r\n#columns:Front,Back'));
      });
      renderProbe(requestExport);
      await userEvent.setup().click(screen.getByTestId('ex-anki'));
      expect(requestExport).toHaveBeenCalledTimes(1);
      expect(requestExport.mock.calls[0][0]).toBe('csv');
      await waitFor(() => expect(screen.getByTestId('ex-status')).toHaveTextContent(t('export.done.title')));
      expect(screen.getByTestId('ex-status')).toHaveTextContent(t('export.done.detail', { file: t('export.anki.file') }));
      expect(screen.getByTestId('ex-backup')).toHaveTextContent(t('export.backup.action'));
      expect(screen.getByTestId('ex-anki')).toHaveTextContent(t('export.anki.action'));
      expect(restored.created).toHaveLength(1);
      expect(restored.created[0].blob?.type).toBe('text/csv; charset=utf-8');
      expect(restored.clicks).toHaveLength(1);
      expect(restored.clicks[0].download).toBe('shixi-anki-20261217T000000Z.csv');
    } finally {
      restored.restore();
    }
  });

  it('uses a relative POST /api/exports/<kind> with X-Shixi-Export: 1, no-store and no body', async () => {
    const restored = stubDownloads();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      expect(input).toBe('/api/exports/backup');
      expect(init?.method).toBe('POST');
      expect(init?.headers).toEqual({ 'X-Shixi-Export': '1' });
      expect(init?.cache).toBe('no-store');
      expect(init?.signal).toBeInstanceOf(AbortSignal);
      expect('body' in (init ?? {})).toBe(false);
      return signedResponse('backup');
    });
    try {
      render(<ExportSection />);
      await userEvent.setup().click(screen.getByTestId('ex-backup'));
      await waitFor(() => expect(screen.getByTestId('ex-status')).toHaveTextContent(t('export.done.title')));
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    } finally {
      fetchSpy.mockRestore();
      restored.restore();
    }
  });

  it('B-03 rejects every invalid response shape without downloading, announces failure and retries the same kind', async () => {
    const backupBytes = new Uint8Array([80, 75, 3, 4]);
    const invalidCases: { name: string; kind: ExportKind; build: () => Response }[] = [
      { name: 'non-200', kind: 'backup', build: () => new Response('{"code":"EXPORT_FAILED"}', { status: 500 }) },
      { name: 'wrong mime', kind: 'backup', build: () => signedResponse('backup', backupBytes, { 'Content-Type': 'text/csv; charset=utf-8' }) },
      { name: 'missing attachment', kind: 'backup', build: () => signedResponse('backup', backupBytes, { 'Content-Disposition': null }) },
      { name: 'inline disposition', kind: 'backup', build: () => signedResponse('backup', backupBytes, { 'Content-Disposition': 'inline; filename="shixi-backup-20261217T000000Z.zip"' }) },
      { name: 'wrong backup filename', kind: 'backup', build: () => signedResponse('backup', backupBytes, { 'Content-Disposition': 'attachment; filename="shixi-backup-bad.zip"' }) },
      { name: 'wrong csv extension', kind: 'csv', build: () => signedResponse('csv', new Uint8Array([35]), { 'Content-Disposition': 'attachment; filename="shixi-anki-20261217T000000Z.zip"' }) },
      { name: 'missing bytes header', kind: 'backup', build: () => signedResponse('backup', backupBytes, { 'X-Shixi-Bytes': null }) },
      { name: 'bytes header mismatch', kind: 'backup', build: () => signedResponse('backup', backupBytes, { 'X-Shixi-Bytes': '5' }) },
      { name: 'zero bytes header', kind: 'backup', build: () => signedResponse('backup', backupBytes, { 'X-Shixi-Bytes': '0' }) },
      { name: 'missing digest header', kind: 'backup', build: () => signedResponse('backup', backupBytes, { 'X-Shixi-SHA256': null }) },
      { name: 'malformed digest header', kind: 'backup', build: () => signedResponse('backup', backupBytes, { 'X-Shixi-SHA256': 'ABC' }) },
      { name: 'wrong digest', kind: 'backup', build: () => signedResponse('backup', backupBytes, { 'X-Shixi-SHA256': '0'.repeat(64) }) },
      { name: 'empty payload', kind: 'backup', build: () => signedResponse('backup', new Uint8Array(0), { 'X-Shixi-Bytes': '1' }) },
      {
        name: 'interrupted stream',
        kind: 'backup',
        build: () => new Response(new ReadableStream<Uint8Array>({
          start(controller) { controller.enqueue(new Uint8Array([1])); controller.error(new Error('interrupted')); },
        }), {
          status: 200,
          headers: {
            'Content-Type': 'application/zip',
            'Content-Disposition': 'attachment; filename="shixi-backup-20261217T000000Z.zip"',
            'X-Shixi-Bytes': '4',
            'X-Shixi-SHA256': 'a'.repeat(64),
          },
        }),
      },
    ];
    for (const testCase of invalidCases) {
      const restored = stubDownloads();
      try {
        const requestExport = vi.fn(async (kind: ExportKind) => (
          requestExport.mock.calls.length === 1 ? testCase.build() : signedResponse(kind, kind === 'backup' ? backupBytes : new Uint8Array([35]))
        ));
        const { unmount } = render(<ExportSection requestExport={requestExport} />);
        fireEvent.click(screen.getByTestId(testCase.kind === 'backup' ? 'ex-backup' : 'ex-anki'));
        await waitFor(() => expect(screen.getByTestId('ex-status')).toHaveTextContent(t('export.fail.title')), { timeout: 2500 });
        const status = screen.getByTestId('ex-status');
        expect(status, testCase.name).toHaveTextContent(t('export.fail.detail', {
          file: t(testCase.kind === 'backup' ? 'export.backup.file' : 'export.anki.file'),
        }));
        expect(requestExport, testCase.name).toHaveBeenCalledTimes(1);
        expect(restored.created, testCase.name).toHaveLength(0);
        expect(restored.clicks, testCase.name).toHaveLength(0);
        const retry = screen.getByTestId('ex-retry');
        expect(retry, testCase.name).not.toHaveAttribute('hidden');
        expect(screen.getByTestId('ex-backup')).not.toBeDisabled();
        expect(screen.getByTestId('ex-anki')).not.toBeDisabled();

        fireEvent.click(retry);
        await waitFor(() => expect(status).toHaveTextContent(t('export.done.title')));
        expect(requestExport, `${testCase.name} retry`).toHaveBeenCalledTimes(2);
        expect(requestExport.mock.calls[1][0], testCase.name).toBe(testCase.kind);
        expect(status).toHaveTextContent(t('export.done.title'));
        expect(status).not.toHaveTextContent(t('export.fail.title'));
        expect(retry).toHaveAttribute('hidden');
        expect(restored.clicks, testCase.name).toHaveLength(1);
        expect(restored.clicks[0].download, testCase.name).toBe(
          testCase.kind === 'backup' ? 'shixi-backup-20261217T000000Z.zip' : 'shixi-anki-20261217T000000Z.csv',
        );
        unmount();
      } finally {
        restored.restore();
      }
    }
  });

  it('B-04 rapid repeat, keyboard repeat and rapid second action never start a second request or wrong-kind download', async () => {
    const restored = stubDownloads();
    try {
      const first = deferred<Response>();
      const requestExport = vi.fn((kind: ExportKind) => (requestExport.mock.calls.length === 1
        ? first.promise
        : Promise.resolve(signedResponse(kind, new Uint8Array([35])))));
      renderProbe(requestExport);
      const backup = screen.getByTestId('ex-backup');
      const anki = screen.getByTestId('ex-anki');
      backup.focus();
      fireEvent.click(backup);
      fireEvent.click(backup);
      fireEvent.click(anki);
      backup.click();
      expect(requestExport).toHaveBeenCalledTimes(1);
      expect(requestExport.mock.calls[0][0]).toBe('backup');
      expect(restored.created).toHaveLength(0);

      await act(async () => {
        first.resolve(signedResponse('backup'));
      });
      await waitFor(() => expect(screen.getByTestId('ex-status')).toHaveTextContent(t('export.done.title')));
      expect(restored.created).toHaveLength(1);

      await userEvent.setup().click(anki);
      await waitFor(() => expect(screen.getByTestId('ex-status')).toHaveTextContent(t('export.done.detail', { file: t('export.anki.file') })));
      expect(requestExport).toHaveBeenCalledTimes(2);
      expect(requestExport.mock.calls.map(call => call[0])).toEqual(['backup', 'csv']);
      expect(restored.created).toHaveLength(2);
      expect(restored.clicks.map(click => click.download)).toEqual([
        'shixi-backup-20261217T000000Z.zip', 'shixi-anki-20261217T000000Z.csv',
      ]);

      const pending = deferred<Response>();
      const second = vi.fn(() => pending.promise);
      const secondRender = render(<ExportSection requestExport={second} />);
      const button = within(secondRender.container).getByTestId('ex-backup');
      button.focus();
      const user = userEvent.setup();
      await user.keyboard('{Enter}{Enter}');
      expect(second).toHaveBeenCalledTimes(1);
      await act(async () => { pending.resolve(signedResponse('backup')); });
      await waitFor(() => expect(screen.getAllByTestId('ex-status')[1]).toHaveTextContent(t('export.done.title')));
    } finally {
      restored.restore();
    }
  });

  it('B-05 retry is reachable, responds once to Enter and Space on separate attempts, and keeps kind', async () => {
    const restored = stubDownloads();
    try {
      const user = userEvent.setup();
      const second = deferred<Response>();
      const third = deferred<Response>();
      let attempt = 0;
      const requestExport = vi.fn((kind: ExportKind) => {
        expect(kind).toBe('backup');
        attempt += 1;
        if (attempt === 1) return Promise.resolve(new Response('{"code":"EXPORT_FAILED"}', { status: 500 }));
        if (attempt === 2) return second.promise;
        return third.promise;
      });
      render(<ExportSection requestExport={requestExport} />);
      const backup = screen.getByTestId('ex-backup');
      backup.focus();
      await user.keyboard('{Enter}');
      await waitFor(() => expect(screen.getByTestId('ex-status')).toHaveTextContent(t('export.fail.title')));
      const retry = screen.getByTestId('ex-retry');
      expect(retry).toBeVisible();
      expect(retry).not.toHaveAttribute('hidden');
      expect(document.activeElement).toBe(retry);

      await user.keyboard('{Enter}');
      expect(requestExport).toHaveBeenCalledTimes(2);
      expect(screen.getByTestId('ex-retry')).toHaveAttribute('hidden');
      await act(async () => { second.resolve(new Response('{"code":"EXPORT_FAILED"}', { status: 500 })); });
      await waitFor(() => expect(screen.getByTestId('ex-status')).toHaveTextContent(t('export.fail.title')));
      expect(document.activeElement).toBe(screen.getByTestId('ex-retry'));

      await user.keyboard(' ');
      expect(requestExport).toHaveBeenCalledTimes(3);
      await act(async () => { third.resolve(signedResponse('backup')); });
      await waitFor(() => expect(screen.getByTestId('ex-status')).toHaveTextContent(t('export.done.title')));
      expect(restored.clicks).toHaveLength(1);
      expect(document.activeElement).toBe(screen.getByTestId('ex-backup'));
    } finally {
      restored.restore();
    }
  });

  it('suppresses held Enter repeats across settlement and double-click repeats while allowing a fresh activation', async () => {
    const restored = stubDownloads();
    try {
      const first = deferred<Response>();
      const requestExport = vi.fn((kind: ExportKind) => (
        requestExport.mock.calls.length === 1 ? first.promise : Promise.resolve(signedResponse(kind))
      ));
      renderProbe(requestExport);
      const anki = screen.getByTestId('ex-anki');
      anki.focus();
      fireEvent.keyDown(anki, { key: 'Enter' });
      fireEvent.click(anki, { detail: 0 });
      expect(requestExport).toHaveBeenCalledTimes(1);
      await act(async () => { first.resolve(signedResponse('csv')); });
      await waitFor(() => expect(screen.getByTestId('ex-status')).toHaveTextContent(t('export.done.title')));
      fireEvent.keyDown(anki, { key: 'Enter', repeat: true });
      fireEvent.click(anki, { detail: 0 });
      expect(requestExport).toHaveBeenCalledTimes(1);
      expect(restored.clicks).toHaveLength(1);
      fireEvent.keyUp(anki, { key: 'Enter' });
      fireEvent.keyDown(anki, { key: 'Enter' });
      fireEvent.click(anki, { detail: 0 });
      expect(requestExport).toHaveBeenCalledTimes(2);
      await waitFor(() => expect(restored.clicks).toHaveLength(2));
      fireEvent.click(anki, { detail: 1 });
      expect(requestExport).toHaveBeenCalledTimes(3);
      await waitFor(() => expect(restored.clicks).toHaveLength(3));
      fireEvent.click(anki, { detail: 2 });
      expect(requestExport).toHaveBeenCalledTimes(3);
      expect(restored.clicks).toHaveLength(3);
      fireEvent.click(anki, { detail: 1 });
      expect(requestExport).toHaveBeenCalledTimes(4);
      await waitFor(() => expect(restored.clicks).toHaveLength(4));
    } finally {
      restored.restore();
    }
  });

  it('does not auto-retry on a held Enter repeat while failure focus rests on Retry', async () => {
    const restored = stubDownloads();
    try {
      let calls = 0;
      const requestExport = vi.fn((kind: ExportKind) => {
        calls += 1;
        if (calls === 1) return Promise.resolve(new Response('{"code":"EXPORT_FAILED"}', { status: 500 }));
        return Promise.resolve(signedResponse(kind));
      });
      renderProbe(requestExport);
      const anki = screen.getByTestId('ex-anki');
      anki.focus();
      fireEvent.keyDown(anki, { key: 'Enter' });
      fireEvent.click(anki, { detail: 0 });
      await waitFor(() => expect(screen.getByTestId('ex-status')).toHaveTextContent(t('export.fail.title')));
      await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('ex-retry')));
      const retry = screen.getByTestId('ex-retry');
      fireEvent.keyDown(retry, { key: 'Enter', repeat: true });
      fireEvent.click(retry, { detail: 0 });
      expect(requestExport).toHaveBeenCalledTimes(1);
      expect(restored.clicks).toHaveLength(0);
      fireEvent.keyUp(retry, { key: 'Enter' });
      fireEvent.keyDown(retry, { key: 'Enter' });
      fireEvent.click(retry, { detail: 0 });
      expect(requestExport).toHaveBeenCalledTimes(2);
      await waitFor(() => expect(restored.clicks).toHaveLength(1));
      expect(restored.clicks[0].download).toBe('shixi-anki-20261217T000000Z.csv');
    } finally {
      restored.restore();
    }
  });

  it('never calls blur while entering busy; the focus loss is only the native disabled fallback', () => {
    focusFallback.enabled = false;
    const restored = stubDownloads();
    try {
      const pending = deferred<Response>();
      const requestExport = vi.fn(() => pending.promise);
      renderProbe(requestExport);
      const backup = screen.getByTestId('ex-backup');
      const anki = screen.getByTestId('ex-anki');
      backup.focus();
      const blurSpy = vi.spyOn(backup, 'blur');
      fireEvent.click(backup);
      expect(backup).toBeDisabled();
      expect(anki).toBeDisabled();
      expect(blurSpy).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(backup);
    } finally {
      restored.restore();
    }
  });

  it('does not cancel or leave busy on Escape', async () => {
    const restored = stubDownloads();
    try {
      const pending = deferred<Response>();
      let signal: AbortSignal | undefined;
      const requestExport = vi.fn((...args: [ExportKind, AbortSignal]) => {
        signal = args[1];
        return pending.promise;
      });
      render(<ExportSection requestExport={requestExport} />);
      await userEvent.setup().click(screen.getByTestId('ex-backup'));
      fireEvent.keyDown(document, { key: 'Escape' });
      fireEvent.keyDown(screen.getByTestId('ex-backup'), { key: 'Escape' });
      expect(signal?.aborted).toBe(false);
      expect(screen.getByTestId('ex-status')).toHaveTextContent(t('export.busy.title'));
      await act(async () => { pending.resolve(signedResponse('backup')); });
      await waitFor(() => expect(screen.getByTestId('ex-status')).toHaveTextContent(t('export.done.title')));
    } finally {
      restored.restore();
    }
  });
});

describe('P1-07 export focus, expiry and visit invalidation (B-05/B-08, SPEC §5)', () => {
  it('restores focus to the same-kind action on success and Retry on failure only when the initiator had focus', async () => {
    const restored = stubDownloads();
    try {
      const user = userEvent.setup();
      let pending = deferred<Response>();
      const requestExport = vi.fn(() => pending.promise);
      renderProbe(requestExport);
      const backup = screen.getByTestId('ex-backup');
      backup.focus();
      await user.keyboard('{Enter}');
      expect(document.activeElement).toBe(document.body);
      await act(async () => { pending.resolve(signedResponse('backup')); });
      await waitFor(() => expect(screen.getByTestId('ex-status')).toHaveTextContent(t('export.done.title')));
      expect(document.activeElement).toBe(backup);

      pending = deferred<Response>();
      await user.click(screen.getByTestId('ex-anki'));
      expect(document.activeElement).toBe(document.body);
      await act(async () => { pending.resolve(signedResponse('csv')); });
      await waitFor(() => expect(screen.getByTestId('ex-status')).toHaveTextContent(t('export.done.detail', { file: t('export.anki.file') })));
      expect(document.activeElement).toBe(screen.getByTestId('ex-anki'));

      pending = deferred<Response>();
      backup.focus();
      await user.keyboard('{Enter}');
      await act(async () => { pending.resolve(new Response('{"code":"EXPORT_FAILED"}', { status: 500 })); });
      await waitFor(() => expect(screen.getByTestId('ex-status')).toHaveTextContent(t('export.fail.title')));
      expect(document.activeElement).toBe(screen.getByTestId('ex-retry'));
    } finally {
      restored.restore();
    }
  });

  it('never restores focus after an unfocused pointer activation or a pointer click on blank space', async () => {
    const restored = stubDownloads();
    const pending = deferred<Response>();
    const requestExport = vi.fn(() => pending.promise);
    try {
      renderProbe(requestExport);
      (document.activeElement as HTMLElement | null)?.blur();
      fireEvent.click(screen.getByTestId('ex-backup'));
      expect(document.activeElement).toBe(document.body);
      await act(async () => { pending.resolve(signedResponse('backup')); });
      await waitFor(() => expect(screen.getByTestId('ex-status')).toHaveTextContent(t('export.done.title')));
      expect(document.activeElement).toBe(document.body);

      const second = deferred<Response>();
      requestExport.mockImplementationOnce(() => second.promise);
      const backup = screen.getByTestId('ex-backup');
      backup.focus();
      fireEvent.keyDown(backup, { key: 'Enter' });
      fireEvent.click(backup);
      fireEvent.pointerDown(document.body);
      await waitFor(() => expect(document.activeElement).toBe(document.body));
      await act(async () => { second.resolve(signedResponse('backup')); });
      await waitFor(() => expect(screen.getByTestId('ex-status')).toHaveTextContent(t('export.done.title')));
      expect(document.activeElement).toBe(document.body);
    } finally {
      restored.restore();
    }
  });

  it('never steals focus after Tab, an independent focus move, or when the document is not focused', async () => {
    const restored = stubDownloads();
    try {
      const user = userEvent.setup();
      let pending = deferred<Response>();
      const requestExport = vi.fn(() => pending.promise);
      renderProbe(requestExport);
      const backup = screen.getByTestId('ex-backup');
      backup.focus();
      await user.keyboard('{Enter}');
      await user.tab();
      const afterTab = document.activeElement as HTMLElement;
      expect(afterTab).not.toBe(backup);
      await act(async () => { pending.resolve(signedResponse('backup')); });
      await waitFor(() => expect(screen.getByTestId('ex-status')).toHaveTextContent(t('export.done.title')));
      expect(document.activeElement).toBe(afterTab);

      pending = deferred<Response>();
      backup.focus();
      await user.keyboard('{Enter}');
      const other = screen.getByTestId('other-control');
      other.focus();
      await act(async () => { pending.resolve(signedResponse('backup')); });
      await waitFor(() => expect(screen.getByTestId('ex-status')).toHaveTextContent(t('export.done.title')));
      expect(document.activeElement).toBe(other);

      pending = deferred<Response>();
      const hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(false);
      backup.focus();
      await user.keyboard('{Enter}');
      await act(async () => { pending.resolve(signedResponse('backup')); });
      await waitFor(() => expect(screen.getByTestId('ex-status')).toHaveTextContent(t('export.done.title')));
      expect(document.activeElement).toBe(document.body);
      hasFocus.mockRestore();
    } finally {
      restored.restore();
    }
  });

  it('aborts at 65 s, reports failure without a download, and does not auto-retry', async () => {
    const restored = stubDownloads();
    vi.useFakeTimers();
    try {
      let capturedSignal: AbortSignal | undefined;
      const requestExport = vi.fn((...args: [ExportKind, AbortSignal]) => {
        const signal = args[1];
        capturedSignal = signal;
        return new Promise<Response>((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        });
      });
      render(<ExportSection requestExport={requestExport} />);
      fireEvent.click(screen.getByTestId('ex-backup'));
      expect(screen.getByTestId('ex-status')).toHaveTextContent(t('export.busy.title'));
      await act(async () => { vi.advanceTimersByTime(64_999); });
      expect(screen.getByTestId('ex-status')).toHaveTextContent(t('export.busy.title'));
      expect(capturedSignal?.aborted).toBe(false);
      await act(async () => {
        vi.advanceTimersByTime(1);
        await Promise.resolve();
      });
      expect(capturedSignal?.aborted).toBe(true);
      expect(screen.getByTestId('ex-status')).toHaveTextContent(t('export.fail.title'));
      expect(screen.getByTestId('ex-retry')).not.toHaveAttribute('hidden');
      expect(requestExport).toHaveBeenCalledTimes(1);
      expect(restored.created).toHaveLength(0);
      expect(restored.clicks).toHaveLength(0);
    } finally {
      restored.restore();
      vi.useRealTimers();
    }
  });

  it('invalidates on unmount so late completion cannot update state or download, and a reopened visit starts clean', async () => {
    const restored = stubDownloads();
    try {
      const pending = deferred<Response>();
      const requestExport = vi.fn(() => pending.promise);
      const first = render(<ExportSection requestExport={requestExport} />);
      const backup = within(first.container).getByTestId('ex-backup');
      backup.focus();
      fireEvent.click(backup);
      expect(restored.created).toHaveLength(0);
      first.unmount();
      await act(async () => { pending.resolve(signedResponse('backup')); await Promise.resolve(); });
      expect(restored.created).toHaveLength(0);
      expect(restored.clicks).toHaveLength(0);

      const second = render(<ExportSection requestExport={vi.fn(async () => signedResponse('backup'))} />);
      const status = within(second.container).getByTestId('ex-status');
      expect(status.textContent).toBe('');
      expect(status).not.toBeVisible();
      expect(within(second.container).getByTestId('ex-retry')).toHaveAttribute('hidden');
      expect(within(second.container).getByTestId('ex-backup')).not.toBeDisabled();
      expect(within(second.container).getByTestId('ex-anki')).not.toBeDisabled();
    } finally {
      restored.restore();
    }
  });

  it('pagehide aborts and ignores late responses; bfcache pageshow starts a clean visit and allows a new request', async () => {
    const restored = stubDownloads();
    try {
      const pending = deferred<Response>();
      let signal: AbortSignal | undefined;
      const requestExport = vi.fn((...args: [ExportKind, AbortSignal]) => {
        signal = args[1];
        return pending.promise;
      });
      renderProbe(requestExport);
      const backup = screen.getByTestId('ex-backup');
      backup.focus();
      await userEvent.setup().keyboard('{Enter}');
      window.dispatchEvent(new Event('pagehide'));
      expect(signal?.aborted).toBe(true);
      await act(async () => { pending.resolve(signedResponse('backup')); await Promise.resolve(); });
      expect(restored.created).toHaveLength(0);
      expect(restored.clicks).toHaveLength(0);

      const restoredPageShow = new Event('pageshow');
      Object.defineProperty(restoredPageShow, 'persisted', { value: true });
      act(() => { window.dispatchEvent(restoredPageShow); });
      expect(screen.getByTestId('ex-status').textContent).toBe('');
      expect(screen.getByTestId('ex-status')).not.toBeVisible();
      expect(screen.getByTestId('ex-retry')).toHaveAttribute('hidden');
      expect(screen.getByTestId('ex-backup')).not.toBeDisabled();
      expect(screen.getByTestId('ex-anki')).not.toBeDisabled();

      requestExport.mockImplementationOnce(async () => signedResponse('csv'));
      await userEvent.setup().click(screen.getByTestId('ex-anki'));
      await waitFor(() => expect(screen.getByTestId('ex-status')).toHaveTextContent(t('export.done.title')));
      expect(restored.clicks).toHaveLength(1);
      expect(restored.clicks[0].download).toBe('shixi-anki-20261217T000000Z.csv');
    } finally {
      restored.restore();
    }
  });

  it('revokes object URLs after browser takes the file and revokes pending URLs on teardown', async () => {
    const restored = stubDownloads();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const { unmount } = render(<ExportSection requestExport={async () => signedResponse('backup')} />);
      fireEvent.click(screen.getByTestId('ex-backup'));
      for (let index = 0; index < 40 && restored.clicks.length === 0; index += 1) {
        await act(async () => { await new Promise(resolve => setImmediate(resolve)); });
      }
      expect(restored.clicks).toHaveLength(1);
      expect(restored.revoked).toHaveLength(0);
      unmount();
      expect(restored.revoked).toEqual([restored.created[0].url]);
    } finally {
      restored.restore();
      vi.useRealTimers();
    }
  });
});

describe('P1-07 export with Settings re-renders (B-08/SPEC §5 retry and reset)', () => {
  it('keeps export result across Settings changes and reset, and never starts an export from settings validation', async () => {
    const restored = stubDownloads();
    try {
      const user = userEvent.setup();
      const requestExport = vi.fn(async () => signedResponse('backup'));
      const firstRender = renderSettings(requestExport);
      const { saveAction, resetAction } = firstRender;
      await user.click(screen.getByTestId('ex-backup'));
      await waitFor(() => expect(screen.getByTestId('ex-status')).toHaveTextContent(t('export.done.title')));
      expect(requestExport).toHaveBeenCalledTimes(1);

      await user.click(screen.getByTestId('st-theme-light'));
      expect(saveAction).toHaveBeenCalledWith({ theme: 'light' });
      const input = screen.getByTestId('st-daily-new');
      fireEvent.change(input, { target: { value: '0' } });
      fireEvent.blur(input);
      expect(screen.getByTestId('st-daily-err')).toBeVisible();
      await user.click(screen.getByTestId('st-reset'));
      await waitFor(() => expect(resetAction).toHaveBeenCalledTimes(1));
      expect(screen.getByTestId('ex-status')).toHaveTextContent(t('export.done.title'));
      expect(screen.getByTestId('ex-retry')).toHaveAttribute('hidden');
      expect(requestExport).toHaveBeenCalledTimes(1);

      const callsBefore = requestExport.mock.calls.length;
      firstRender.unmount();
      const failedRequester = vi.fn(async () => new Response('{"code":"EXPORT_FAILED"}', { status: 500 }));
      const second = renderSettings(failedRequester);
      await user.click(screen.getByTestId('ex-anki'));
      await waitFor(() => expect(screen.getByTestId('ex-status')).toHaveTextContent(t('export.fail.title')));
      expect(document.activeElement).toBe(screen.getByTestId('ex-retry'));
      await user.click(screen.getByTestId('st-theme-dark'));
      expect(screen.getByTestId('ex-status')).toHaveTextContent(t('export.fail.title'));
      expect(screen.getByTestId('ex-retry')).not.toHaveAttribute('hidden');
      expect(failedRequester).toHaveBeenCalledTimes(1);
      expect(requestExport).toHaveBeenCalledTimes(callsBefore);
      second.unmount();
    } finally {
      restored.restore();
    }
  });

  it('exposes no additional testids and keeps the fixed tab stops for this section', () => {
    renderSettings(vi.fn());
    expect(tabStops()).toEqual([...BASE_STOPS, 'ex-backup', 'ex-anki', 'st-reset']);
    const section = screen.getByTestId('ex-section');
    expect([section, ...Array.from(section.querySelectorAll<HTMLElement>('[data-testid]'))]
      .map(el => el.dataset.testid)).toEqual(EX_IDS);
  });
});
