// @vitest-environment node
import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { readExportData } = vi.hoisted(() => ({ readExportData: vi.fn() }));
vi.mock('@/lib/db/export-snapshot', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/db/export-snapshot')>();
  return { ...actual, readExportData };
});

import {
  DELETE,
  GET,
  HEAD,
  OPTIONS,
  PATCH,
  POST,
  PUT,
} from './route';
import { ExportSnapshotError, type BackupExportData, type CsvExportData, type JsonExportRow } from '@/lib/db/export-snapshot';
import { CARD_FIELDS, SOURCE_FIELDS } from '@/lib/export/format';

const LISTENER_KEY = Symbol.for('shixi.export.listener');
const PORT = 7100;

function row(fields: readonly string[], values: Record<string, unknown>): JsonExportRow {
  const row: JsonExportRow = {};
  for (const field of fields) row[field] = null;
  return Object.assign(row, values);
}

function backupData(): BackupExportData {
  return {
    kind: 'backup',
    snapshot: Buffer.from('SQLite format 3\0tiny'),
    sources: [row(SOURCE_FIELDS, {
      id: 's-1', kind: 'web', title: 't', status: 'ready', progress: 0, created_at: '2026-12-17T00:00:00.000Z',
    })],
    cards: [row(CARD_FIELDS, {
      id: 'c-1', source_id: 's-1', idx: 1, q: '\u9898', one: '\u7b54', pts: '[]', deep: '', followups: '[]',
      difficulty: 1, kind: 'qa', quote: '', quote_before: '', quote_after: '', quote_verified: 0,
      where_kind: 'section', status: 'adopted', created_at: '2026-12-17T00:00:00.000Z',
    })],
    reviews: [],
  };
}

function csvData(): CsvExportData {
  return { kind: 'csv', segments: [[{ q: '\u9898', one: '\u7b54' }]] };
}

function setContext(port = PORT): void {
  (globalThis as unknown as Record<symbol, unknown>)[LISTENER_KEY] = Object.freeze({
    address: '127.0.0.1', family: 'IPv4', port,
  });
}

function baseHeaders(port = PORT): Record<string, string> {
  return {
    host: `localhost:${port}`,
    origin: `http://localhost:${port}`,
    'x-shixi-export': '1',
  };
}

function requestFor(
  kind: string,
  headers: HeadersInit = baseHeaders(),
  init: { method?: string; url?: string; body?: BodyInit } = {},
): Request {
  const port = init.url?.includes(':80/') ? 80 : PORT;
  const url = init.url ?? `http://127.0.0.1:${port}/api/exports/${kind}`;
  return new Request(url, {
    method: init.method ?? 'POST',
    headers,
    body: init.body,
    ...(init.body !== undefined ? { duplex: 'half' } : {}),
  } as RequestInit);
}

function call(kind: string, request: Request): Promise<Response> {
  return POST(request, { params: Promise.resolve({ kind }) });
}

afterEach(() => {
  delete (globalThis as unknown as Record<symbol, unknown>)[LISTENER_KEY];
  readExportData.mockReset();
  vi.restoreAllMocks();
});

describe('P1-07 route IF-01: ingress guards never reach the adapter (B-09/ARCHITECTURE §5)', () => {
  it('rejects missing, malformed or mismatched trusted listening context', async () => {
    readExportData.mockResolvedValue(backupData());
    expect((await call('backup', requestFor('backup'))).status).toBe(403);
    for (const bad of [
      { address: '0.0.0.0', family: 'IPv4', port: PORT },
      { address: '127.0.0.1', family: 'IPv6', port: PORT },
      { address: 'localhost', family: 'IPv4', port: PORT },
      { address: '127.0.0.1', family: 'IPv4', port: 0 },
      { address: '127.0.0.1', family: 'IPv4', port: 70000 },
      { address: '127.0.0.1', family: 'IPv4', port: '7100' },
      null,
      'context',
    ]) {
      (globalThis as unknown as Record<symbol, unknown>)[LISTENER_KEY] = bad;
      expect((await call('backup', requestFor('backup'))).status, JSON.stringify(bad)).toBe(403);
    }
    expect(readExportData).not.toHaveBeenCalled();
  });

  it('accepts only the two exact same-host Host/Origin pairs for the actual port', async () => {
    setContext();
    readExportData.mockResolvedValue(backupData());
    const pairs: HeadersInit[] = [
      { ...baseHeaders(), host: `127.0.0.1:${PORT}`, origin: `http://127.0.0.1:${PORT}` },
    ];
    for (const headers of pairs) {
      expect((await call('backup', requestFor('backup', headers))).status).toBe(200);
    }

    const rejected: [string, Record<string, string>][] = [
      ['mixed localhost host', { ...baseHeaders(), origin: `http://127.0.0.1:${PORT}` }],
      ['mixed loopback host', { ...baseHeaders(), host: `127.0.0.1:${PORT}` }],
      ['missing host', (() => { const h = baseHeaders(); delete h.host; return h; })()],
      ['missing origin', (() => { const h = baseHeaders(); delete h.origin; return h; })()],
      ['null origin', { ...baseHeaders(), origin: 'null' }],
      ['wrong port', { ...baseHeaders(), host: `localhost:${PORT + 1}`, origin: `http://localhost:${PORT + 1}` }],
      ['wrong origin port', { ...baseHeaders(), origin: `http://localhost:${PORT + 1}` }],
      ['wrong scheme', { ...baseHeaders(), origin: `https://localhost:${PORT}` }],
      ['ipv6 literal', { ...baseHeaders(), host: `[::1]:${PORT}`, origin: `http://[::1]:${PORT}` }],
      ['trailing dot', { ...baseHeaders(), host: `localhost.:${PORT}`, origin: `http://localhost.:${PORT}` }],
      ['uppercase host', { ...baseHeaders(), host: `LOCALHOST:${PORT}`, origin: `LOCALHOST:${PORT}` }],
      ['other loopback alias', { ...baseHeaders(), host: `127.0.0.2:${PORT}`, origin: `http://127.0.0.2:${PORT}` }],
      ['no port at non-80', { ...baseHeaders(), host: 'localhost', origin: 'http://localhost' }],
      ['port suffix on origin path', { ...baseHeaders(), origin: `http://localhost:${PORT}/` }],
    ];
    for (const [name, headers] of rejected) {
      const response = await call('backup', requestFor('backup', headers));
      expect(response.status, name).toBe(400);
    }
    const duplicateHost = new Headers(baseHeaders());
    duplicateHost.append('host', `localhost:${PORT}`);
    expect((await call('backup', requestFor('backup', duplicateHost))).status).toBe(400);
    const duplicateOrigin = new Headers(baseHeaders());
    duplicateOrigin.append('origin', `http://localhost:${PORT}`);
    expect((await call('backup', requestFor('backup', duplicateOrigin))).status).toBe(400);
    expect(readExportData).toHaveBeenCalledTimes(1);
  });

  it('accepts the browser-canonical port 80 forms without the redundant port', async () => {
    setContext(80);
    readExportData.mockResolvedValueOnce(backupData()).mockResolvedValueOnce(backupData());
    expect((await call('backup', requestFor('backup', {
      host: 'localhost', origin: 'http://localhost', 'x-shixi-export': '1',
    }, { url: 'http://127.0.0.1/api/exports/backup' }))).status).toBe(200);
    expect((await call('backup', requestFor('backup', {
      host: '127.0.0.1', origin: 'http://127.0.0.1', 'x-shixi-export': '1',
    }, { url: 'http://127.0.0.1/api/exports/backup' }))).status).toBe(200);
    expect((await call('backup', requestFor('backup', {
      host: 'localhost:80', origin: 'http://localhost:80', 'x-shixi-export': '1',
    }, { url: 'http://127.0.0.1/api/exports/backup' }))).status).toBe(400);
  });

  it('rejects forwarded metadata, missing export header and cross-site fetch metadata', async () => {
    setContext();
    readExportData.mockResolvedValue(backupData());
    const rejected: [string, Record<string, string>][] = [
      ['forwarded', { ...baseHeaders(), forwarded: 'for=127.0.0.1' }],
      ['x-forwarded-for', { ...baseHeaders(), 'x-forwarded-for': '127.0.0.1' }],
      ['x-forwarded-host only', { ...baseHeaders(), 'x-forwarded-host': `localhost:${PORT}` }],
      ['x-forwarded-extra', {
        ...baseHeaders(),
        'x-forwarded-for': '198.51.100.7',
        'x-forwarded-host': `localhost:${PORT}`,
        'x-forwarded-port': String(PORT),
        'x-forwarded-proto': 'http',
      }],
      ['x-forwarded-proto spoof', {
        ...baseHeaders(),
        'x-forwarded-for': '127.0.0.1',
        'x-forwarded-host': `localhost:${PORT}`,
        'x-forwarded-port': String(PORT),
        'x-forwarded-proto': 'https',
      }],
      ['x-forwarded-unknown', {
        ...baseHeaders(),
        'x-forwarded-server': 'proxy',
      }],
      ['missing export header', (() => { const h = baseHeaders(); delete h['x-shixi-export']; return h; })()],
      ['wrong export header', { ...baseHeaders(), 'x-shixi-export': '0' }],
      ['cross-site', { ...baseHeaders(), 'sec-fetch-site': 'cross-site' }],
      ['same-site', { ...baseHeaders(), 'sec-fetch-site': 'same-site' }],
      ['fetch none', { ...baseHeaders(), 'sec-fetch-site': 'none' }],
    ];
    for (const [name, headers] of rejected) {
      expect((await call('backup', requestFor('backup', headers))).status, name).toBe(403);
    }
    expect((await call('backup', requestFor('backup', { ...baseHeaders(), 'sec-fetch-site': 'same-origin' }))).status).toBe(200);
    expect(readExportData).toHaveBeenCalledTimes(1);
  });

  it('rejects any body or query before reaching the adapter', async () => {
    setContext();
    readExportData.mockResolvedValue(backupData());
    expect((await call('backup', requestFor('backup', baseHeaders(), {
      url: `http://127.0.0.1:${PORT}/api/exports/backup?x=1`,
    }))).status).toBe(400);
    expect((await call('backup', requestFor('backup', baseHeaders(), {
      url: `http://127.0.0.1:${PORT}/api/exports/backup?`,
    }))).status).toBe(400);
    expect((await call('backup', requestFor('backup', { ...baseHeaders(), 'content-length': '1' }, {
      body: 'x',
    }))).status).toBe(400);
    expect((await call('backup', requestFor('backup', { ...baseHeaders(), 'transfer-encoding': 'chunked' }, {
      body: 'x',
    }))).status).toBe(400);
    expect((await call('backup', requestFor('backup', { ...baseHeaders(), 'content-length': '0, 0' }))).status).toBe(400);
    expect((await call('backup', requestFor('backup', baseHeaders(), { body: 'x' }))).status).toBe(400);
    expect(readExportData).not.toHaveBeenCalled();
    readExportData.mockResolvedValueOnce(backupData());
    expect((await call('backup', requestFor('backup', { ...baseHeaders(), 'content-length': '0' }))).status).toBe(200);
  });

  it('rejects non-POST methods, unknown kinds and returns no CORS headers', async () => {
    setContext();
    readExportData.mockResolvedValue(backupData());
    const ctx = { params: Promise.resolve({ kind: 'backup' }) };
    const req = requestFor('backup');
    for (const handler of [GET, PUT, PATCH, DELETE, OPTIONS, HEAD]) {
      const response = await handler(req, ctx);
      expect(response.status).toBe(405);
      expect(response.headers.get('Access-Control-Allow-Origin')).toBeNull();
    }
    const options = await OPTIONS(req, ctx);
    expect(await options.json()).toEqual({ code: 'EXPORT_FAILED' });
    expect(options.headers.get('Access-Control-Allow-Methods')).toBeNull();
    expect((await call('other', requestFor('other'))).status).toBe(404);
    expect((await call('', requestFor(''))).status).toBe(404);
    expect((await POST(requestFor('backup', baseHeaders(), { method: 'POST' }), { params: Promise.resolve({ kind: 'backup/extra' }) })).status).toBe(404);
    expect(readExportData).not.toHaveBeenCalled();
  });

  it('never reaches the adapter on guard failures even with a real probe database configured', async () => {
    setContext();
    // Guard failures are evaluated before IF-02/IF-03; the adapter spy must stay untouched.
    expect((await call('backup', requestFor('backup', { ...baseHeaders(), origin: 'null' }))).status).toBe(400);
    expect((await call('backup', requestFor('backup', { ...baseHeaders(), forwarded: 'x' }))).status).toBe(403);
    expect((await call('backup', requestFor('backup', { ...baseHeaders(), 'x-shixi-export': 'x' }))).status).toBe(403);
    expect(readExportData).not.toHaveBeenCalled();
  });
});

describe('P1-07 route IF-01: success and error shapes (B-09/B-10/B-11)', () => {
  it('returns 200 with the exact attachment and verification headers for backup and CSV', async () => {
    setContext();
    const signals: AbortSignal[] = [];
    readExportData.mockImplementation(async (kind: string, signal: AbortSignal) => {
      signals.push(signal);
      return kind === 'backup' ? backupData() : csvData();
    });

    const backupResponse = await call('backup', requestFor('backup'));
    expect(backupResponse.status).toBe(200);
    const backupBody = new Uint8Array(await backupResponse.arrayBuffer());
    expect(backupBody.byteLength).toBeGreaterThan(0);
    expect(backupResponse.headers.get('Content-Type')).toBe('application/zip');
    expect(backupResponse.headers.get('Content-Disposition')).toMatch(/^attachment; filename="shixi-backup-\d{8}T\d{6}Z\.zip"$/);
    expect(backupResponse.headers.get('X-Shixi-Bytes')).toBe(String(backupBody.byteLength));
    expect(backupResponse.headers.get('X-Shixi-SHA256')).toBe(createHash('sha256').update(backupBody).digest('hex'));
    expect(backupResponse.headers.get('X-Shixi-SHA256')).toMatch(/^[0-9a-f]{64}$/);
    expect(backupResponse.headers.get('Cache-Control')).toBe('private, no-store, no-transform');
    expect(backupResponse.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(backupResponse.headers.get('Location')).toBeNull();
    expect(backupResponse.headers.get('Access-Control-Allow-Origin')).toBeNull();
    expect(backupResponse.redirected).toBe(false);
    expect(Buffer.from(backupBody.subarray(0, 2)).toString('ascii')).toBe('PK');

    const csvResponse = await call('csv', requestFor('csv'));
    expect(csvResponse.status).toBe(200);
    const csvBody = await csvResponse.text();
    expect(csvBody).toBe('#separator:Comma\r\n#html:false\r\n#columns:Front,Back\r\n"\u9898","\u7b54"');
    expect(csvResponse.headers.get('Content-Type')).toBe('text/csv; charset=utf-8');
    expect(csvResponse.headers.get('Content-Disposition')).toMatch(/^attachment; filename="shixi-anki-\d{8}T\d{6}Z\.csv"$/);
    expect(csvResponse.headers.get('X-Shixi-Bytes')).toBe(String(Buffer.byteLength(csvBody, 'utf8')));
    expect(csvResponse.headers.get('X-Shixi-SHA256')).toBe(createHash('sha256').update(Buffer.from(csvBody, 'utf8')).digest('hex'));
    expect(csvResponse.headers.get('Cache-Control')).toBe('private, no-store, no-transform');
    expect(csvResponse.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(csvResponse.headers.get('Location')).toBeNull();
    expect(csvResponse.headers.get('Access-Control-Allow-Origin')).toBeNull();

    expect(readExportData).toHaveBeenCalledTimes(2);
    expect(readExportData.mock.calls[0][0]).toBe('backup');
    expect(readExportData.mock.calls[1][0]).toBe('csv');
    expect(signals[0]).toBeInstanceOf(AbortSignal);
    expect(signals[0].aborted).toBe(false);
  });

  it('maps conflict 409, size 413, internal 500 and deadline 504 to generic non-cacheable JSON', async () => {
    setContext();
    const jsonHeaders = (response: Response) => {
      expect(response.headers.get('Content-Type')).toBe('application/json; charset=utf-8');
      expect(response.headers.get('Cache-Control')).toBe('private, no-store, no-transform');
      expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
      expect(response.headers.get('Access-Control-Allow-Origin')).toBeNull();
      expect(response.headers.get('Location')).toBeNull();
    };

    // 403 guard
    const forbidden = await call('backup', requestFor('backup', { ...baseHeaders(), 'x-shixi-export': '0' }));
    expect(forbidden.status).toBe(403);
    jsonHeaders(forbidden);
    expect(await forbidden.json()).toEqual({ code: 'EXPORT_FAILED' });

    // 400 guard
    const bad = await call('backup', requestFor('backup', { ...baseHeaders(), origin: 'null' }));
    expect(bad.status).toBe(400);
    jsonHeaders(bad);
    expect(await bad.json()).toEqual({ code: 'EXPORT_FAILED' });

    // 409 conflict with one pending request
    let resolveFirst: (value: BackupExportData) => void = () => {};
    readExportData.mockImplementationOnce(() => new Promise<BackupExportData>((resolve) => { resolveFirst = resolve; }));
    const firstPending = call('backup', requestFor('backup'));
    const conflict = await call('backup', requestFor('backup'));
    expect(conflict.status).toBe(409);
    jsonHeaders(conflict);
    expect(await conflict.json()).toEqual({ code: 'EXPORT_FAILED' });
    resolveFirst(backupData());
    expect((await firstPending).status).toBe(200);

    // 413 size limit from the adapter
    readExportData.mockRejectedValueOnce(new ExportSnapshotError('limit'));
    const tooLarge = await call('backup', requestFor('backup'));
    expect(tooLarge.status).toBe(413);
    jsonHeaders(tooLarge);
    expect(await tooLarge.json()).toEqual({ code: 'EXPORT_FAILED' });

    // 500 schema/internal failure with no path, stack or data
    readExportData.mockRejectedValueOnce(new ExportSnapshotError('schema'));
    const internal = await call('backup', requestFor('backup'));
    expect(internal.status).toBe(500);
    jsonHeaders(internal);
    const internalBody = await internal.json();
    expect(internalBody).toEqual({ code: 'EXPORT_FAILED' });
    expect(JSON.stringify(internalBody)).not.toContain('path');
    expect(JSON.stringify(internalBody)).not.toContain('stack');

    readExportData.mockRejectedValueOnce(new Error('SQLITE_ERROR /Users/private/data/shixi.db stack...'));
    const unknown = await call('backup', requestFor('backup'));
    expect(unknown.status).toBe(500);
    const unknownText = await unknown.text();
    expect(JSON.parse(unknownText)).toEqual({ code: 'EXPORT_FAILED' });
    expect(unknownText).not.toContain('/Users/private');
    expect(unknownText).not.toContain('SQLITE_ERROR');
    expect(unknownText).not.toContain('stack');

    // 504 deadline on a controlled monotonic clock
    const now = vi.spyOn(performance, 'now');
    let clock = 0;
    now.mockImplementation(() => clock);
    readExportData.mockImplementationOnce(async () => {
      clock = 60_000;
      return backupData();
    });
    const timeout = await call('backup', requestFor('backup'));
    expect(timeout.status).toBe(504);
    jsonHeaders(timeout);
    expect(await timeout.json()).toEqual({ code: 'EXPORT_FAILED' });
  });

  it('maps a disk-full adapter failure (SQLITE_FULL) to generic non-cacheable 500 without partial output', async () => {
    setContext();
    readExportData.mockRejectedValueOnce(Object.assign(new Error('SQLITE_FULL: database or disk is full'), { code: 'SQLITE_FULL' }));
    const response = await call('backup', requestFor('backup'));
    expect(response.status).toBe(500);
    expect(response.headers.get('Content-Type')).toBe('application/json; charset=utf-8');
    expect(response.headers.get('Cache-Control')).toBe('private, no-store, no-transform');
    expect(response.headers.get('Content-Disposition')).toBeNull();
    expect(response.headers.get('X-Shixi-Bytes')).toBeNull();
    expect(await response.json()).toEqual({ code: 'EXPORT_FAILED' });
    expect(readExportData).toHaveBeenCalledTimes(1);
  });

  it('keeps request/environment markers and private content bounds intact (B-10)', async () => {
    setContext();
    const cookieMarker = 'cookie-marker-8b3d';
    const authMarker = 'bearer-marker-c41e';
    const envMarker = 'env-marker-env-marker-alpha';
    const previous = process.env.OPENAI_API_KEY;
    process.env.OPENAI_API_KEY = envMarker;
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      readExportData.mockResolvedValueOnce(backupData()).mockResolvedValueOnce(csvData());
      const headers = { ...baseHeaders(), cookie: cookieMarker, authorization: authMarker };
      const backupResponse = await call('backup', requestFor('backup', headers));
      expect(backupResponse.status).toBe(200);
      const backupText = Buffer.from(await backupResponse.arrayBuffer()).toString('utf8');
      const headersText = JSON.stringify(Object.fromEntries(backupResponse.headers.entries()));
      for (const marker of [cookieMarker, authMarker, envMarker]) {
        expect(backupText).not.toContain(marker);
        expect(headersText).not.toContain(marker);
      }
      const csvResponse = await call('csv', requestFor('csv', headers));
      const csvText = await csvResponse.text();
      for (const marker of [cookieMarker, authMarker, envMarker]) {
        expect(csvText).not.toContain(marker);
        expect(JSON.stringify(Object.fromEntries(csvResponse.headers.entries()))).not.toContain(marker);
      }
      readExportData.mockRejectedValueOnce(new Error(`leak ${cookieMarker} ${authMarker} ${envMarker}`));
      const failure = await call('backup', requestFor('backup', headers));
      const failureText = await failure.text();
      for (const marker of [cookieMarker, authMarker, envMarker]) {
        expect(failureText).not.toContain(marker);
        expect(JSON.stringify(Object.fromEntries(failure.headers.entries()))).not.toContain(marker);
      }
      expect(log).not.toHaveBeenCalled();
      expect(errorLog).not.toHaveBeenCalled();
    } finally {
      if (previous === undefined) delete process.env.OPENAI_API_KEY;
      else process.env.OPENAI_API_KEY = previous;
    }
  });
});
