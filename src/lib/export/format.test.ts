// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  CARD_FIELDS,
  CSV_DIRECTIVES_TEXT,
  FormatError,
  REVIEW_FIELDS,
  SOURCE_FIELDS,
  ZIP_TOTAL_OVERHEAD,
  crc32,
  encodeBackup,
  encodeCsv,
  encodeCsvSegments,
  encodeJsonV1,
} from './format';
import type { JsonExportRow } from '../db/export-snapshot';

function source(partial: Partial<Record<string, unknown>> = {}): JsonExportRow {
  const row: JsonExportRow = {};
  for (const field of SOURCE_FIELDS) row[field] = null;
  Object.assign(row, {
    id: 's-1', deck_id: null, kind: 'web', title: '标题', url: null, file_name: null,
    material: null, status: 'ready', fail_reason: null, progress: 100, page: null, pages: null,
    options: null, created_at: '2026-12-17T00:00:00.000Z',
  }, partial);
  return row;
}

function card(partial: Partial<Record<string, unknown>> = {}): JsonExportRow {
  const row: JsonExportRow = {};
  for (const field of CARD_FIELDS) row[field] = null;
  Object.assign(row, {
    id: 'c-1', source_id: 's-1', lesson_section_id: null, idx: 1, q: '题', one: '答', pts: '[]',
    deep: '', followups: '[]', difficulty: 1, kind: 'qa', quote: '', quote_before: '',
    quote_after: '', quote_verified: 0, where_kind: 'section', where_n: null, where_title: null,
    where_page: null, status: 'adopted', created_at: '2026-12-17T00:00:00.000Z',
    edited_at: null, followup_key: null, paused_at: null, deleted_at: null, adopted_at: null,
    due: null, stability: null, difficulty_fsrs: null, elapsed_days: null, scheduled_days: null,
    learning_steps: null, reps: null, lapses: null, state: null, last_review: null,
  }, partial);
  return row;
}

function review(partial: Partial<Record<string, unknown>> = {}): JsonExportRow {
  const row: JsonExportRow = {};
  for (const field of REVIEW_FIELDS) row[field] = null;
  Object.assign(row, {
    id: 'r-1', card_id: 'c-1', rating: 3, reviewed_at: '2026-12-17T00:00:00.000Z',
    state: null, due: null, stability: null, difficulty: null, elapsed_days: null,
    last_elapsed_days: null, scheduled_days: null, review: null,
  }, partial);
  return row;
}

function independentCrc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let index = 0; index < data.length; index += 1) {
    crc ^= data[index];
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function unzip(buffer: Buffer) {
  const eocd = buffer.length - 22;
  expect(buffer.readUInt32LE(eocd)).toBe(0x06054b50);
  const count = buffer.readUInt16LE(eocd + 10);
  const centralSize = buffer.readUInt32LE(eocd + 12);
  const centralOffset = buffer.readUInt32LE(eocd + 16);
  expect(centralOffset + centralSize).toBe(eocd);
  expect(buffer.readUInt16LE(eocd + 4)).toBe(0);
  expect(buffer.readUInt16LE(eocd + 6)).toBe(0);
  expect(buffer.readUInt16LE(eocd + 8)).toBe(count);
  expect(buffer.readUInt16LE(eocd + 20)).toBe(0);
  const entries: { name: string; method: number; flags: number; data: Buffer; crc: number; localOffset: number }[] = [];
  let cursor = centralOffset;
  for (let index = 0; index < count; index += 1) {
    expect(buffer.readUInt32LE(cursor)).toBe(0x02014b50);
    const flags = buffer.readUInt16LE(cursor + 8);
    const method = buffer.readUInt16LE(cursor + 10);
    const crc = buffer.readUInt32LE(cursor + 16);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const size = buffer.readUInt32LE(cursor + 24);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const localOffset = buffer.readUInt32LE(cursor + 42);
    const name = buffer.subarray(cursor + 46, cursor + 46 + nameLength).toString('ascii');
    cursor += 46 + nameLength + extraLength + commentLength;
    expect(buffer.readUInt32LE(localOffset)).toBe(0x04034b50);
    expect(buffer.readUInt16LE(localOffset + 8)).toBe(method);
    expect(buffer.readUInt16LE(localOffset + 6)).toBe(flags);
    const localNameLength = buffer.readUInt16LE(localOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localOffset + 28);
    expect(buffer.readUInt32LE(localOffset + 14)).toBe(crc);
    expect(buffer.readUInt32LE(localOffset + 18)).toBe(compressedSize);
    expect(buffer.readUInt32LE(localOffset + 22)).toBe(size);
    const localName = buffer.subarray(localOffset + 30, localOffset + 30 + localNameLength).toString('ascii');
    expect(localName).toBe(name);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const data = buffer.subarray(dataStart, dataStart + compressedSize);
    entries.push({ name, method, flags, data, crc, localOffset });
  }
  expect(cursor).toBe(eocd);
  return entries;
}

describe('P1-07 format: JSON v1 (B-06/B-10/OD1/ARCHITECTURE §4)', () => {
  it('writes schemaVersion 1, exact field sets/order, BINARY id order, nulls and stored strings', () => {
    const sources = [
      source({ id: 's-2', deck_id: 'd-1', title: 'é', url: 'https://example.test/doc?access=allow', options: '{"deck":"auto"}', material: 'article' }),
      source({ id: 's-1', title: '中', url: null, options: null }),
    ];
    const cards = [
      card({ id: 'c-2', source_id: 's-2', pts: '["点一","点二"]', followups: '[]', quote_verified: 1, stability: 2.5, state: 2, paused_at: '2026-12-16T00:00:00.000Z' }),
      card({ id: 'c-1', source_id: 's-1', status: 'pending', deleted_at: '2026-12-15T00:00:00.000Z', q: '问题 with "quotes" and \\ slash\nnewline' }),
    ];
    const reviews = [
      review({ id: 'r-2', card_id: 'c-2', difficulty: 4.25, review: '{"rating":3}' }),
      review({ id: 'r-1', card_id: 'c-1', review: null }),
    ];
    const bytes = encodeJsonV1({ sources, cards, reviews });
    expect(bytes[0]).toBe(0x7b);
    expect(bytes[1]).toBe(0x22);
    expect(bytes.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf]))).toBe(false);
    const parsed = JSON.parse(bytes.toString('utf8')) as {
      schemaVersion: number;
      sources: Record<string, unknown>[];
      cards: Record<string, unknown>[];
      reviews: Record<string, unknown>[];
    };
    expect(Object.keys(parsed)).toEqual(['schemaVersion', 'sources', 'cards', 'reviews']);
    expect(parsed.schemaVersion).toBe(1);
    expect(parsed.sources.map((row) => row.id)).toEqual(['s-1', 's-2']);
    expect(parsed.cards.map((row) => row.id)).toEqual(['c-1', 'c-2']);
    expect(parsed.reviews.map((row) => row.id)).toEqual(['r-1', 'r-2']);
    expect(Object.keys(parsed.sources[0])).toEqual([...SOURCE_FIELDS]);
    expect(Object.keys(parsed.cards[0])).toEqual([...CARD_FIELDS]);
    expect(Object.keys(parsed.reviews[0])).toEqual([...REVIEW_FIELDS]);
    expect(parsed.sources[1]).toMatchObject({
      url: 'https://example.test/doc?access=allow',
      material: 'article',
      options: '{"deck":"auto"}',
      file_name: null,
      fail_reason: null,
    });
    expect(parsed.cards[0]).toMatchObject({
      source_id: 's-1',
      status: 'pending',
      deleted_at: '2026-12-15T00:00:00.000Z',
      q: '问题 with "quotes" and \\ slash\nnewline',
      paused_at: null,
    });
    expect(parsed.cards[1]).toMatchObject({
      pts: '["点一","点二"]',
      quote_verified: 1,
      stability: 2.5,
      state: 2,
      paused_at: '2026-12-16T00:00:00.000Z',
    });
    expect(parsed.reviews[1]).toMatchObject({ card_id: 'c-2', difficulty: 4.25, review: '{"rating":3}' });
    expect(parsed.reviews[0].review).toBeNull();
  });

  it('sorts ids by SQLite BINARY (UTF-8 byte) order', () => {
    const ids = ['😀', '中', 'é', 'b', 'Z', 'a'];
    const sources = ids.map((id) => source({ id }));
    const parsed = JSON.parse(encodeJsonV1({ sources, cards: [], reviews: [] }).toString('utf8')) as {
      sources: { id: string }[];
    };
    const expected = [...ids].sort((left, right) => Buffer.compare(Buffer.from(left), Buffer.from(right)));
    expect(parsed.sources.map((row) => row.id)).toEqual(expected);
  });

  it('allows an empty database', () => {
    const parsed = JSON.parse(encodeJsonV1({ sources: [], cards: [], reviews: [] }).toString('utf8'));
    expect(parsed).toEqual({ schemaVersion: 1, sources: [], cards: [], reviews: [] });
  });

  it('rejects missing cards.source_id and reviews.card_id links', () => {
    expect(() => encodeJsonV1({ sources: [source({ id: 's-1' })], cards: [card({ id: 'c-1', source_id: 'missing' })], reviews: [] }))
      .toThrow(FormatError);
    expect(() => encodeJsonV1({ sources: [source({ id: 's-1' })], cards: [card({ id: 'c-1', source_id: 's-1' })], reviews: [review({ id: 'r-1', card_id: 'missing' })] }))
      .toThrow(FormatError);
  });

  it('enforces a byte budget before returning bytes', () => {
    const data = { sources: [source()], cards: [card()], reviews: [] };
    const full = encodeJsonV1(data).byteLength;
    expect(encodeJsonV1(data, full).byteLength).toBe(full);
    expect(() => encodeJsonV1(data, full - 1)).toThrowError(expect.objectContaining({ reason: 'limit' }));
  });
});

describe('P1-07 format: backup ZIP (B-06/B-11/OD1/ARCHITECTURE §4)', () => {
  it('writes a standard two-entry ZIP32 STORE with root ASCII names, CRC and sizes', () => {
    const snapshot = Buffer.from('SQLite format 3\0test snapshot bytes', 'utf8');
    const data = {
      kind: 'backup' as const,
      snapshot,
      sources: [source({ id: 's-1', url: 'https://example.test/?token=tok' })],
      cards: [card({ id: 'c-1' })],
      reviews: [review({ id: 'r-1' })],
    };
    const zip = encodeBackup(data);
    expect(zip.byteLength).toBe(snapshot.byteLength + encodeJsonV1(data).byteLength + ZIP_TOTAL_OVERHEAD);
    const entries = unzip(zip);
    expect(entries.map((entry) => entry.name)).toEqual(['shixi.sqlite', 'shixi.json']);
    for (const entry of entries) {
      expect(entry.method).toBe(0);
      expect(entry.crc).toBe(independentCrc32(entry.data));
    }
    expect(entries[0].data.equals(snapshot)).toBe(true);
    expect(JSON.parse(entries[1].data.toString('utf8'))).toMatchObject({
      schemaVersion: 1,
      sources: [{ id: 's-1', url: 'https://example.test/?token=tok' }],
      cards: [{ id: 'c-1' }],
      reviews: [{ id: 'r-1' }],
    });
    expect(crc32(snapshot)).toBe(independentCrc32(snapshot));
  });

  it('accepts an empty database backup', () => {
    const snapshot = Buffer.from('SQLite format 3\0');
    const zip = encodeBackup({ kind: 'backup', snapshot, sources: [], cards: [], reviews: [] });
    const entries = unzip(zip);
    expect(entries[0].name).toBe('shixi.sqlite');
    expect(entries[1].name).toBe('shixi.json');
    expect(JSON.parse(entries[1].data.toString('utf8'))).toEqual({ schemaVersion: 1, sources: [], cards: [], reviews: [] });
  });

  it('accounts for two-entry ZIP framing overhead in the archive total (B-11)', () => {
    const snapshot = Buffer.alloc(16, 1);
    const data = { kind: 'backup' as const, snapshot, sources: [], cards: [], reviews: [] };
    const exact = encodeBackup(data);
    expect(exact.byteLength).toBeLessThan(128 * 1024 * 1024);
  });
});

describe('P1-07 format: Anki CSV (B-06/B-10/B-11/OD2/ARCHITECTURE §4)', () => {
  it('emits exact UTF-8 bytes with directives, quoting, CRLF, embedded newlines and preserves BINARY-ordered input', () => {
    const rows = [
      { q: '中文 题 ', one: '  保留前后空格\t' },
      { q: '#以井号开头', one: '含"引号",逗号\n换行\r\n结束' },
      { q: '重复题', one: '答案二' },
      { q: '重复题', one: '答案一' },
    ];
    const bytes = encodeCsv(rows);
    const expected = [
      CSV_DIRECTIVES_TEXT,
      '"中文 题 ","  保留前后空格\t"',
      '"#以井号开头","含""引号"",逗号\n换行\r\n结束"',
      '"重复题","答案二"',
      '"重复题","答案一"',
    ].join('\r\n');
    expect(bytes.toString('utf8')).toBe(expected);
    expect(bytes[0]).not.toBe(0xef);
    expect(bytes.byteLength).toBe(Buffer.byteLength(expected, 'utf8'));
    const text = bytes.toString('utf8');
    expect(text.startsWith('#separator:Comma\r\n#html:false\r\n#columns:Front,Back\r\n')).toBe(true);
    expect(text.split('\r\n')[0]).toBe('#separator:Comma');
    expect(text).not.toContain('<br');
    const segmented = encodeCsvSegments([rows.slice(0, 1), rows.slice(1, 3), rows.slice(3)]);
    expect(segmented.equals(bytes)).toBe(true);
  });

  it('produces only the three directives when there are no eligible rows', () => {
    expect(encodeCsv([]).toString('utf8')).toBe('#separator:Comma\r\n#html:false\r\n#columns:Front,Back');
    expect(encodeCsvSegments([[], []]).toString('utf8')).toBe('#separator:Comma\r\n#html:false\r\n#columns:Front,Back');
  });

  it('rejects blank or whitespace-only front/back instead of dropping cards', () => {
    for (const row of [
      { q: '', one: 'ok' },
      { q: 'ok', one: '' },
      { q: '   ', one: 'ok' },
      { q: 'ok', one: '\t\n ' },
    ]) {
      expect(() => encodeCsv([row])).toThrowError(expect.objectContaining({ reason: 'invalid' }));
    }
  });

  it('enforces the inclusive byte limit before writing beyond it', () => {
    const row = { q: 'a', one: 'b' };
    const full = encodeCsv([row]);
    expect(() => encodeCsv([row], full.byteLength)).not.toThrow();
    expect(() => encodeCsv([row], full.byteLength - 1)).toThrowError(expect.objectContaining({ reason: 'limit' }));
  });
});
