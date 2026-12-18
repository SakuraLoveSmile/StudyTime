import {
  MAX_DB_SNAPSHOT_BYTES,
  MAX_EXPORT_ARTIFACT_BYTES,
  type BackupExportData,
  type CsvExportRow,
  type JsonExportRow,
} from '../db/export-snapshot';

export const SOURCE_FIELDS = [
  'id', 'deck_id', 'kind', 'title', 'url', 'file_name', 'material', 'status', 'fail_reason',
  'progress', 'page', 'pages', 'options', 'created_at',
] as const;

export const CARD_FIELDS = [
  'id', 'source_id', 'lesson_section_id', 'idx', 'q', 'one', 'pts', 'deep', 'followups',
  'difficulty', 'kind', 'quote', 'quote_before', 'quote_after', 'quote_verified', 'where_kind',
  'where_n', 'where_title', 'where_page', 'status', 'created_at', 'edited_at', 'followup_key',
  'paused_at', 'deleted_at', 'adopted_at', 'due', 'stability', 'difficulty_fsrs', 'elapsed_days',
  'scheduled_days', 'learning_steps', 'reps', 'lapses', 'state', 'last_review',
] as const;

export const REVIEW_FIELDS = [
  'id', 'card_id', 'rating', 'reviewed_at', 'state', 'due', 'stability', 'difficulty',
  'elapsed_days', 'last_elapsed_days', 'scheduled_days', 'review',
] as const;

export type FormatErrorReason = 'limit' | 'invalid';

export class FormatError extends Error {
  constructor(readonly reason: FormatErrorReason) {
    super(`export format rejected: ${reason}`);
    this.name = 'FormatError';
  }
}

const ZIP_ENTRIES = ['shixi.sqlite', 'shixi.json'] as const;
const CSV_DIRECTIVES = ['#separator:Comma', '#html:false', '#columns:Front,Back'] as const;
const CSV_DIRECTIVES_TEXT = CSV_DIRECTIVES.join('\r\n');
const CHUNK = 64 * 1024;
const STRING_CHUNK = 1_048_576;

class ByteWriter {
  private parts: Buffer[] = [];
  private current: Buffer = Buffer.allocUnsafe(CHUNK);
  private used = 0;
  private total = 0;

  constructor(private readonly maxBytes: number) {}

  private ensure(size: number): void {
    if (this.total + size > this.maxBytes) throw new FormatError('limit');
  }

  writeAscii(text: string): void {
    this.writeBytes(Buffer.from(text, 'utf8'));
  }

  writeBytes(bytes: Uint8Array): void {
    this.ensure(bytes.byteLength);
    let source: Buffer;
    if (Buffer.isBuffer(bytes)) source = bytes;
    else source = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let offset = 0;
    while (offset < source.byteLength) {
      const room = CHUNK - this.used;
      const take = Math.min(room, source.byteLength - offset);
      source.copy(this.current, this.used, offset, offset + take);
      this.used += take;
      this.total += take;
      offset += take;
      if (this.used === CHUNK) {
        this.parts.push(this.current);
        this.current = Buffer.allocUnsafe(CHUNK);
        this.used = 0;
      }
    }
  }

  writeUtf8(text: string): void {
    if (text.length === 0) return;
    if (!text.isWellFormed()) throw new FormatError('invalid');
    const bytes = Buffer.byteLength(text, 'utf8');
    this.ensure(bytes);
    if (bytes <= STRING_CHUNK) {
      this.writeBytes(Buffer.from(text, 'utf8'));
      return;
    }
    let start = 0;
    while (start < text.length) {
      let end = Math.min(text.length, start + STRING_CHUNK);
      if (end < text.length) {
        const last = text.charCodeAt(end - 1);
        const next = text.charCodeAt(end);
        if (last >= 0xd800 && last <= 0xdbff && next >= 0xdc00 && next <= 0xdfff) end -= 1;
      }
      this.writeBytes(Buffer.from(text.slice(start, end), 'utf8'));
      start = end;
    }
  }

  toBuffer(): Buffer {
    if (this.used > 0) this.parts.push(this.current.subarray(0, this.used));
    if (this.parts.length === 0) return Buffer.alloc(0);
    if (this.parts.length === 1) return this.parts[0];
    return Buffer.concat(this.parts, this.total);
  }
}

function compareBinary(left: string, right: string): number {
  return Buffer.compare(Buffer.from(left, 'utf8'), Buffer.from(right, 'utf8'));
}

function jsonEscape(code: number): string {
  switch (code) {
    case 0x08:
      return '\\b';
    case 0x09:
      return '\\t';
    case 0x0a:
      return '\\n';
    case 0x0c:
      return '\\f';
    case 0x0d:
      return '\\r';
    case 0x22:
      return '\\"';
    case 0x5c:
      return '\\\\';
    default:
      return `\\u${code.toString(16).padStart(4, '0')}`;
  }
}

function writeRawJsonSegment(writer: ByteWriter, segment: string): void {
  if (segment.length === 0) return;
  if (segment.isWellFormed()) {
    writer.writeUtf8(segment);
    return;
  }
  let start = 0;
  for (let index = 0; index < segment.length; index += 1) {
    const code = segment.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = segment.charCodeAt(index + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        index += 1;
        continue;
      }
      writer.writeUtf8(segment.slice(start, index));
      writer.writeAscii(`\\u${code.toString(16).padStart(4, '0')}`);
      start = index + 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      writer.writeUtf8(segment.slice(start, index));
      writer.writeAscii(`\\u${code.toString(16).padStart(4, '0')}`);
      start = index + 1;
    }
  }
  writer.writeUtf8(segment.slice(start));
}

function writeJsonString(writer: ByteWriter, value: string): void {
  writer.writeAscii('"');
  const pattern = /["\\\u0000-\u001f]/g;
  let last = 0;
  for (const match of value.matchAll(pattern)) {
    const index = match.index ?? 0;
    writeRawJsonSegment(writer, value.slice(last, index));
    writer.writeAscii(jsonEscape(value.charCodeAt(index)));
    last = index + 1;
  }
  writeRawJsonSegment(writer, value.slice(last));
  writer.writeAscii('"');
}

function writeJsonValue(writer: ByteWriter, value: unknown): void {
  if (value === null) {
    writer.writeAscii('null');
    return;
  }
  if (typeof value === 'string') {
    writeJsonString(writer, value);
    return;
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new FormatError('invalid');
    writer.writeAscii(JSON.stringify(value));
    return;
  }
  throw new FormatError('invalid');
}

function validateId(row: JsonExportRow): string {
  if (typeof row.id !== 'string' || row.id.length === 0) throw new FormatError('invalid');
  return row.id;
}

function sortedRows(rows: JsonExportRow[]): JsonExportRow[] {
  for (const row of rows) validateId(row);
  return [...rows].sort((left, right) => compareBinary(left.id as string, right.id as string));
}

function validateRelations(data: { sources: JsonExportRow[]; cards: JsonExportRow[]; reviews: JsonExportRow[] }): void {
  const sourceIds = new Set<string>();
  for (const row of data.sources) {
    const id = validateId(row);
    if (sourceIds.has(id)) throw new FormatError('invalid');
    sourceIds.add(id);
  }
  const cardIds = new Set<string>();
  for (const row of data.cards) {
    const id = validateId(row);
    if (cardIds.has(id)) throw new FormatError('invalid');
    if (typeof row.source_id !== 'string' || !sourceIds.has(row.source_id)) throw new FormatError('invalid');
    cardIds.add(id);
  }
  const reviewIds = new Set<string>();
  for (const row of data.reviews) {
    const id = validateId(row);
    if (reviewIds.has(id)) throw new FormatError('invalid');
    if (typeof row.card_id !== 'string' || !cardIds.has(row.card_id)) throw new FormatError('invalid');
    reviewIds.add(id);
  }
}

function writeObject(
  writer: ByteWriter,
  row: JsonExportRow,
  fields: readonly string[],
): void {
  writer.writeAscii('{');
  for (let index = 0; index < fields.length; index += 1) {
    const field = fields[index];
    if (index > 0) writer.writeAscii(',');
    if (!Object.hasOwn(row, field)) throw new FormatError('invalid');
    writer.writeAscii(JSON.stringify(field));
    writer.writeAscii(':');
    writeJsonValue(writer, row[field]);
  }
  writer.writeAscii('}');
}

export function encodeJsonV1(
  data: { sources: JsonExportRow[]; cards: JsonExportRow[]; reviews: JsonExportRow[] },
  maxBytes: number = MAX_EXPORT_ARTIFACT_BYTES,
): Buffer {
  const sources = sortedRows(data.sources);
  const cards = sortedRows(data.cards);
  const reviews = sortedRows(data.reviews);
  validateRelations({ sources, cards, reviews });
  const writer = new ByteWriter(maxBytes);
  writer.writeAscii('{"schemaVersion":1,"sources":[');
  for (let index = 0; index < sources.length; index += 1) {
    if (index > 0) writer.writeAscii(',');
    writeObject(writer, sources[index], SOURCE_FIELDS);
  }
  writer.writeAscii('],"cards":[');
  for (let index = 0; index < cards.length; index += 1) {
    if (index > 0) writer.writeAscii(',');
    writeObject(writer, cards[index], CARD_FIELDS);
  }
  writer.writeAscii('],"reviews":[');
  for (let index = 0; index < reviews.length; index += 1) {
    if (index > 0) writer.writeAscii(',');
    writeObject(writer, reviews[index], REVIEW_FIELDS);
  }
  writer.writeAscii(']}');
  return writer.toBuffer();
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = (value & 1) !== 0 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
})();

export function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let index = 0; index < data.byteLength; index += 1) {
    crc = CRC_TABLE[(crc ^ data[index]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function zipFrameOverhead(names: readonly string[]): number {
  let overhead = 22;
  for (const name of names) {
    const nameBytes = Buffer.byteLength(name, 'utf8');
    overhead += 30 + nameBytes + 46 + nameBytes;
  }
  return overhead;
}

const ZIP_TOTAL_OVERHEAD = zipFrameOverhead(ZIP_ENTRIES);

function buildZip(entries: { name: string; data: Uint8Array }[], maxBytes: number): Buffer {
  let total = zipFrameOverhead(entries.map((entry) => entry.name));
  for (const entry of entries) {
    if (entry.data.byteLength > 0xffffffff) throw new FormatError('limit');
    total += entry.data.byteLength;
  }
  if (total > maxBytes) throw new FormatError('limit');
  const output = Buffer.allocUnsafe(total);
  let offset = 0;
  const central: { name: Buffer; crc: number; size: number; localOffset: number }[] = [];
  for (const entry of entries) {
    if (!/^[\x20-\x7e]+$/.test(entry.name)) throw new FormatError('invalid');
    const name = Buffer.from(entry.name, 'utf8');
    const crc = crc32(entry.data);
    const size = entry.data.byteLength;
    const localOffset = offset;
    output.writeUInt32LE(0x04034b50, offset);
    output.writeUInt16LE(20, offset + 4);
    output.writeUInt16LE(0, offset + 6);
    output.writeUInt16LE(0, offset + 8);
    output.writeUInt16LE(0, offset + 10);
    output.writeUInt16LE(0x0021, offset + 12);
    output.writeUInt32LE(crc, offset + 14);
    output.writeUInt32LE(size, offset + 18);
    output.writeUInt32LE(size, offset + 22);
    output.writeUInt16LE(name.byteLength, offset + 26);
    output.writeUInt16LE(0, offset + 28);
    offset += 30;
    name.copy(output, offset);
    offset += name.byteLength;
    Buffer.from(entry.data.buffer, entry.data.byteOffset, entry.data.byteLength).copy(output, offset);
    offset += size;
    central.push({ name, crc, size, localOffset });
  }
  const centralOffset = offset;
  for (const entry of central) {
    output.writeUInt32LE(0x02014b50, offset);
    output.writeUInt16LE(20, offset + 4);
    output.writeUInt16LE(20, offset + 6);
    output.writeUInt16LE(0, offset + 8);
    output.writeUInt16LE(0, offset + 10);
    output.writeUInt16LE(0, offset + 12);
    output.writeUInt16LE(0x0021, offset + 14);
    output.writeUInt32LE(entry.crc, offset + 16);
    output.writeUInt32LE(entry.size, offset + 20);
    output.writeUInt32LE(entry.size, offset + 24);
    output.writeUInt16LE(entry.name.byteLength, offset + 28);
    output.writeUInt16LE(0, offset + 30);
    output.writeUInt16LE(0, offset + 32);
    output.writeUInt16LE(0, offset + 34);
    output.writeUInt16LE(0, offset + 36);
    output.writeUInt32LE(0, offset + 38);
    output.writeUInt32LE(entry.localOffset, offset + 42);
    offset += 46;
    entry.name.copy(output, offset);
    offset += entry.name.byteLength;
  }
  const centralSize = offset - centralOffset;
  output.writeUInt32LE(0x06054b50, offset);
  output.writeUInt16LE(0, offset + 4);
  output.writeUInt16LE(0, offset + 6);
  output.writeUInt16LE(central.length, offset + 8);
  output.writeUInt16LE(central.length, offset + 10);
  output.writeUInt32LE(centralSize, offset + 12);
  output.writeUInt32LE(centralOffset, offset + 16);
  output.writeUInt16LE(0, offset + 20);
  offset += 22;
  if (offset !== total) throw new FormatError('invalid');
  return output;
}

export function encodeBackup(data: BackupExportData): Buffer {
  const snapshot = data.snapshot;
  if (!(snapshot instanceof Uint8Array)) throw new FormatError('invalid');
  if (snapshot.byteLength > MAX_DB_SNAPSHOT_BYTES) throw new FormatError('limit');
  const jsonCapacity = MAX_EXPORT_ARTIFACT_BYTES - snapshot.byteLength - ZIP_TOTAL_OVERHEAD;
  if (jsonCapacity < 0) throw new FormatError('limit');
  const json = encodeJsonV1({ sources: data.sources, cards: data.cards, reviews: data.reviews }, jsonCapacity);
  const total = snapshot.byteLength + json.byteLength + ZIP_TOTAL_OVERHEAD;
  if (total > MAX_EXPORT_ARTIFACT_BYTES) throw new FormatError('limit');
  return buildZip(
    [
      { name: ZIP_ENTRIES[0], data: snapshot },
      { name: ZIP_ENTRIES[1], data: json },
    ],
    MAX_EXPORT_ARTIFACT_BYTES,
  );
}

function countQuotes(value: string): number {
  let count = 0;
  let index = value.indexOf('"');
  while (index !== -1) {
    count += 1;
    index = value.indexOf('"', index + 1);
  }
  return count;
}

function writeCsvField(writer: ByteWriter, value: string): void {
  const quotes = countQuotes(value);
  if (quotes === 0) {
    writer.writeUtf8(value);
    return;
  }
  writer.writeUtf8(value.replaceAll('"', '""'));
}

function validateCsvRow(row: CsvExportRow): void {
  if (typeof row.q !== 'string' || typeof row.one !== 'string') throw new FormatError('invalid');
  if (!row.q.isWellFormed() || !row.one.isWellFormed()) throw new FormatError('invalid');
  if (row.q.trim().length === 0 || row.one.trim().length === 0) throw new FormatError('invalid');
}

export function encodeCsvSegments(
  segments: readonly (readonly CsvExportRow[])[],
  maxBytes: number = MAX_EXPORT_ARTIFACT_BYTES,
): Buffer {
  const writer = new ByteWriter(maxBytes);
  writer.writeAscii(CSV_DIRECTIVES_TEXT);
  for (const segment of segments) {
    for (const row of segment) {
      validateCsvRow(row);
      writer.writeAscii('\r\n"');
      writeCsvField(writer, row.q);
      writer.writeAscii('","');
      writeCsvField(writer, row.one);
      writer.writeAscii('"');
    }
  }
  return writer.toBuffer();
}

export function encodeCsv(rows: CsvExportRow[], maxBytes: number = MAX_EXPORT_ARTIFACT_BYTES): Buffer {
  return encodeCsvSegments([rows], maxBytes);
}

export { ZIP_TOTAL_OVERHEAD, CSV_DIRECTIVES_TEXT };
