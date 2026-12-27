// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';

const { readExportData } = vi.hoisted(() => ({ readExportData: vi.fn() }));
vi.mock('@/lib/db/export-snapshot', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/db/export-snapshot')>();
  return { ...actual, readExportData };
});

import {
  CARD_FIELDS,
  SOURCE_FIELDS,
  ZIP_TOTAL_OVERHEAD,
  encodeJsonV1,
} from './format';
import { ExportError, generateExport } from './service';
import type { BackupExportData, CsvExportData, JsonExportRow } from '../db/export-snapshot';

const MAX = 128 * 1024 * 1024;
const DIRECTIVES = '#separator:Comma\r\n#html:false\r\n#columns:Front,Back';

function sourceRow(partial: Partial<Record<string, unknown>> = {}): JsonExportRow {
  const row: JsonExportRow = {};
  for (const field of SOURCE_FIELDS) row[field] = null;
  Object.assign(row, {
    id: 's-1', deck_id: null, kind: 'web', title: 't', url: null, file_name: null, material: null,
    status: 'ready', fail_reason: null, progress: 0, page: null, pages: null, options: null,
    created_at: '2026-12-17T00:00:00.000Z',
  }, partial);
  return row;
}

function cardRow(partial: Partial<Record<string, unknown>> = {}): JsonExportRow {
  const row: JsonExportRow = {};
  for (const field of CARD_FIELDS) row[field] = null;
  Object.assign(row, {
    id: 'c-1', source_id: 's-1', lesson_section_id: null, idx: 1, q: '题', one: '答', pts: '[]',
    deep: '', followups: '[]', difficulty: 1, kind: 'qa', quote: '', quote_before: '', quote_after: '',
    quote_verified: 0, where_kind: 'section', where_n: null, where_title: null, where_page: null,
    status: 'adopted', created_at: '2026-12-17T00:00:00.000Z', edited_at: null, followup_key: null,
    paused_at: null, deleted_at: null, adopted_at: null, due: null, stability: null,
    difficulty_fsrs: null, elapsed_days: null, scheduled_days: null, learning_steps: null, reps: null,
    lapses: null, state: null, last_review: null,
  }, partial);
  return row;
}

function backupData(partial: Partial<BackupExportData> = {}): BackupExportData {
  return {
    kind: 'backup',
    snapshot: Buffer.from('SQLite format 3\0tiny'),
    sources: [sourceRow()],
    cards: [cardRow()],
    reviews: [],
    ...partial,
  };
}

function csvData(rows: { q: string; one: string }[] = [{ q: '题', one: '答' }]): CsvExportData {
  return { kind: 'csv', segments: [rows] };
}

const signal = () => new AbortController().signal;

afterEach(() => {
  readExportData.mockReset();
  vi.restoreAllMocks();
});

describe('P1-07 service IF-02: formats, headers metadata and single-flight (OD1/OD2/B-01/B-02/B-09)', () => {
  it('returns a verified backup ZIP with byte count, digest and application filename', async () => {
    const data = backupData();
    readExportData.mockResolvedValue(data);
    const file = await generateExport('backup', signal());
    expect(readExportData).toHaveBeenCalledTimes(1);
    expect(readExportData.mock.calls[0][0]).toBe('backup');
    expect(file.mime).toBe('application/zip');
    expect(file.filename).toMatch(/^shixi-backup-\d{8}T\d{6}Z\.zip$/);
    expect(file.byteLength).toBe(file.bytes.byteLength);
    expect(file.byteLength).toBeGreaterThan(0);
    expect(file.sha256).toMatch(/^[0-9a-f]{64}$/);
    const { createHash } = await import('node:crypto');
    expect(file.sha256).toBe(createHash('sha256').update(file.bytes).digest('hex'));
    expect(Buffer.from(file.bytes.subarray(0, 4)).readUInt32LE(0)).toBe(0x04034b50);
  });

  it('returns a CSV with exact UTF-8 bytes and Anki filename', async () => {
    readExportData.mockResolvedValue(csvData());
    const file = await generateExport('csv', signal());
    expect(readExportData).toHaveBeenCalledTimes(1);
    expect(readExportData.mock.calls[0][0]).toBe('csv');
    expect(file.mime).toBe('text/csv; charset=utf-8');
    expect(file.filename).toMatch(/^shixi-anki-\d{8}T\d{6}Z\.csv$/);
    expect(Buffer.from(file.bytes).toString('utf8')).toBe(`${DIRECTIVES}\r\n"题","答"`);
    expect(file.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('rejects an invalid kind and maps adapter failures to generic statuses', async () => {
    await expect(generateExport('other' as never, signal())).rejects.toMatchObject({ status: 400 });
    expect(readExportData).not.toHaveBeenCalled();

    const { ExportSnapshotError } = await import('../db/export-snapshot');
    readExportData.mockRejectedValueOnce(new ExportSnapshotError('limit'));
    await expect(generateExport('backup', signal())).rejects.toMatchObject({ status: 413 });
    readExportData.mockRejectedValueOnce(new ExportSnapshotError('schema'));
    await expect(generateExport('backup', signal())).rejects.toMatchObject({ status: 500 });
    readExportData.mockRejectedValueOnce(new Error('boom /private/path secret-data'));
    const failure = await generateExport('backup', signal()).catch((error) => error);
    expect(failure).toBeInstanceOf(ExportError);
    expect(failure.status).toBe(500);
    expect(failure.message).toBe('EXPORT_FAILED');
    expect(JSON.stringify(failure)).not.toContain('private');
    expect(readExportData).toHaveBeenCalledTimes(3);
  });

  it('rejects a second concurrent request with 409 without touching the first, then accepts a new one after settlement', async () => {
    let resolveFirst: (value: BackupExportData) => void = () => {};
    const first = new Promise<BackupExportData>((resolve) => { resolveFirst = resolve; });
    readExportData.mockImplementationOnce(() => first);
    readExportData.mockResolvedValueOnce(csvData());
    const pending = generateExport('backup', signal());
    await expect(generateExport('csv', signal())).rejects.toMatchObject({ status: 409 });
    expect(readExportData).toHaveBeenCalledTimes(1);
    resolveFirst(backupData());
    const file = await pending;
    expect(file.mime).toBe('application/zip');
    const next = await generateExport('csv', signal());
    expect(next.mime).toBe('text/csv; charset=utf-8');
    expect(readExportData).toHaveBeenCalledTimes(2);
  });
});

describe('P1-07 service IF-02: 60 s monotonic deadline and abort cleanup (OD3/B-11/ARCHITECTURE §5)', () => {
  it('accepts 59,999 ms, rejects exactly 60,000 ms and 60,001 ms with 504 even after a blocking operation returns', async () => {
    const now = vi.spyOn(performance, 'now');
    for (const [elapsed, shouldFail] of [[59_999, false], [60_000, true], [60_001, true]] as const) {
      let clock = 0;
      now.mockImplementation(() => clock);
      readExportData.mockImplementationOnce(async () => {
        clock = elapsed;
        return backupData();
      });
      if (shouldFail) {
        await expect(generateExport('backup', signal()), `${elapsed}`).rejects.toMatchObject({ status: 504 });
      } else {
        const file = await generateExport('backup', signal());
        expect(file.byteLength).toBeGreaterThan(0);
      }
    }
    expect(readExportData).toHaveBeenCalledTimes(3);
  });

  it('discards a late uninterruptible result, holds the gate until settlement and releases after cleanup', async () => {
    const now = vi.spyOn(performance, 'now');
    let clock = 0;
    now.mockImplementation(() => clock);
    let resolveLate: (value: CsVLike) => void = () => {};
    type CsVLike = CsvExportData;
    readExportData.mockImplementationOnce(() => new Promise<CsVLike>((resolve) => { resolveLate = resolve; }));
    const late = generateExport('csv', signal());
    await expect(generateExport('csv', signal())).rejects.toMatchObject({ status: 409 });
    clock = 60_000;
    resolveLate(csvData());
    await expect(late).rejects.toMatchObject({ status: 504 });
    expect(readExportData).toHaveBeenCalledTimes(1);
    clock = 100_000;
    readExportData.mockResolvedValueOnce(csvData());
    const next = await generateExport('csv', signal());
    expect(next.byteLength).toBeGreaterThan(0);
  });

  it('rejects with 504 after a real late result and does not auto-retry or emit partial bytes', async () => {
    const now = vi.spyOn(performance, 'now');
    let clock = 0;
    now.mockImplementation(() => clock);
    readExportData.mockImplementation(async () => {
      clock += 60_000;
      return csvData();
    });
    const failure = await generateExport('csv', signal()).catch((error) => error);
    expect(failure).toBeInstanceOf(ExportError);
    expect(failure.status).toBe(504);
    expect(failure.message).toBe('EXPORT_FAILED');
    expect(readExportData).toHaveBeenCalledTimes(1);
    await expect(generateExport('csv', signal())).rejects.toMatchObject({ status: 504 });
    expect(readExportData).toHaveBeenCalledTimes(2);
  });

  it('aborts in-flight work and releases the gate only after the driver settles', async () => {
    const controller = new AbortController();
    const firstSignal: AbortSignal[] = [];
    let resolveDriver: (value: CsvExportData) => void = () => {};
    readExportData.mockImplementationOnce((_kind, adapterSignal: AbortSignal) => {
      firstSignal.push(adapterSignal);
      return new Promise<CsvExportData>((resolve) => { resolveDriver = resolve; });
    });
    const pending = generateExport('csv', controller.signal);
    controller.abort();
    expect(firstSignal[0].aborted).toBe(true);
    await expect(generateExport('csv', signal())).rejects.toMatchObject({ status: 409 });
    expect(readExportData).toHaveBeenCalledTimes(1);
    resolveDriver(csvData());
    await expect(pending).rejects.toMatchObject({ status: 500 });
    readExportData.mockResolvedValueOnce(csvData());
    const next = await generateExport('csv', signal());
    expect(next.byteLength).toBeGreaterThan(0);
    expect(readExportData).toHaveBeenCalledTimes(2);
  });
});

describe('P1-07 service IF-02: 128 MiB artifact limits inclusive (OD3/B-11)', () => {
  it('accepts CSV at exactly 128 MiB and rejects one byte over without truncating', async () => {
    const overhead = Buffer.byteLength(DIRECTIVES, 'utf8') + 2 + 5 + 1;
    const exactLen = MAX - overhead;
    const big = 'a'.repeat(exactLen + 1);
    readExportData.mockResolvedValueOnce(csvData([{ q: big.slice(0, exactLen - 1), one: 'b' }]));
    const below = await generateExport('csv', signal());
    expect(below.byteLength).toBe(MAX - 1);

    readExportData.mockResolvedValueOnce(csvData([{ q: big.slice(0, exactLen), one: 'b' }]));
    const exact = await generateExport('csv', signal());
    expect(exact.byteLength).toBe(MAX);
    expect(exact.bytes.byteLength).toBe(MAX);

    readExportData.mockResolvedValueOnce(csvData([{ q: big.slice(0, exactLen + 1), one: 'b' }]));
    await expect(generateExport('csv', signal())).rejects.toMatchObject({ status: 413 });
    expect(readExportData).toHaveBeenCalledTimes(3);
  }, 120_000);

  it('accepts backup ZIP at exactly 128 MiB including framing and rejects one byte over', async () => {
    const snapshot = Buffer.alloc(1024, 0x41);
    const base = encodeJsonV1({
      sources: [sourceRow()],
      cards: [cardRow({ q: '' })],
      reviews: [],
    }).byteLength;
    const targetJson = MAX - snapshot.byteLength - ZIP_TOTAL_OVERHEAD;
    const nth = targetJson - base;
    const big = 'a'.repeat(nth + 1);
    const make = (length: number): BackupExportData => backupData({
      snapshot,
      sources: [sourceRow()],
      cards: [cardRow({ q: big.slice(0, length) })],
      reviews: [],
    });

    readExportData.mockResolvedValueOnce(make(nth - 1));
    const below = await generateExport('backup', signal());
    expect(below.byteLength).toBe(MAX - 1);

    readExportData.mockResolvedValueOnce(make(nth));
    const exact = await generateExport('backup', signal());
    expect(exact.byteLength).toBe(MAX);
    expect(exact.bytes.byteLength).toBe(MAX);

    readExportData.mockResolvedValueOnce(make(nth + 1));
    await expect(generateExport('backup', signal())).rejects.toMatchObject({ status: 413 });
    expect(readExportData).toHaveBeenCalledTimes(3);
  }, 120_000);

  it('rejects a backup snapshot over 64 MiB at the service boundary but allows CSV', async () => {
    readExportData.mockResolvedValueOnce(backupData({ snapshot: Buffer.alloc(64 * 1024 * 1024 + 1, 0) }));
    await expect(generateExport('backup', signal())).rejects.toMatchObject({ status: 413 });
    readExportData.mockResolvedValueOnce(csvData());
    const csv = await generateExport('csv', signal());
    expect(csv.mime).toBe('text/csv; charset=utf-8');
    expect(readExportData).toHaveBeenCalledTimes(2);
  });

  it('never adds environment or request markers to outputs or errors (B-10)', async () => {
    const marker = 'env-marker-env-marker-alpha';
    const previous = process.env.OPENAI_API_KEY;
    process.env.OPENAI_API_KEY = marker;
    try {
      readExportData.mockResolvedValueOnce(csvData([{ q: '题', one: '答' }]));
      const file = await generateExport('csv', signal());
      expect(Buffer.from(file.bytes).toString('utf8')).not.toContain(marker);
      expect(JSON.stringify(file)).not.toContain(marker);
      readExportData.mockRejectedValueOnce(new Error(`failed with ${marker}`));
      const failure = await generateExport('csv', signal()).catch((error) => error);
      expect(JSON.stringify(failure)).not.toContain(marker);
      expect(failure.message).toBe('EXPORT_FAILED');
    } finally {
      if (previous === undefined) delete process.env.OPENAI_API_KEY;
      else process.env.OPENAI_API_KEY = previous;
    }
  });
});
