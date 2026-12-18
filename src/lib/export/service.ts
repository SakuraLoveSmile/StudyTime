import { createHash } from 'node:crypto';
import {
  ExportSnapshotError,
  MAX_DB_SNAPSHOT_BYTES,
  MAX_EXPORT_ARTIFACT_BYTES,
  readExportData,
  type ExportKind,
} from '@/lib/db/export-snapshot';
import { encodeBackup, encodeCsvSegments, FormatError } from './format';

export type { ExportKind } from '@/lib/db/export-snapshot';

export const EXPORT_DEADLINE_MS = 60_000;

export interface ExportFile {
  bytes: Uint8Array;
  byteLength: number;
  mime: 'application/zip' | 'text/csv; charset=utf-8';
  sha256: string;
  filename: string;
}

export class ExportError extends Error {
  constructor(readonly status: number) {
    super('EXPORT_FAILED');
    this.name = 'ExportError';
  }
}

let activeToken: symbol | null = null;

function utcStamp(date: Date): string {
  return `${date.toISOString().slice(0, 19).replaceAll('-', '').replaceAll(':', '')}Z`;
}

function isExportKind(kind: unknown): kind is ExportKind {
  return kind === 'backup' || kind === 'csv';
}

/** IF-02: one guarded export at a time; returns the completed verified file. */
export async function generateExport(kind: ExportKind, signal: AbortSignal): Promise<ExportFile> {
  if (!isExportKind(kind)) throw new ExportError(400);
  if (activeToken !== null) throw new ExportError(409);
  const token = Symbol('export-request');
  activeToken = token;

  const controller = new AbortController();
  let deadlineTripped = false;
  const start = performance.now();
  const onAbort = () => controller.abort();
  if (signal.aborted) onAbort();
  signal.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => {
    deadlineTripped = true;
    controller.abort();
  }, EXPORT_DEADLINE_MS);
  timer.unref?.();

  const checkDeadline = (): void => {
    if (deadlineTripped || performance.now() - start >= EXPORT_DEADLINE_MS) {
      throw new ExportError(504);
    }
  };
  const checkAbort = (): void => {
    if (signal.aborted) throw new ExportError(500);
  };
  const finalize = (
    bytes: Uint8Array,
    mime: ExportFile['mime'],
    prefix: 'backup' | 'anki',
  ): ExportFile => {
    if (bytes.byteLength === 0) throw new ExportError(500);
    if (bytes.byteLength > MAX_EXPORT_ARTIFACT_BYTES) throw new ExportError(413);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    checkDeadline();
    checkAbort();
    const stamp = utcStamp(new Date());
    const filename = prefix === 'backup' ? `shixi-backup-${stamp}.zip` : `shixi-anki-${stamp}.csv`;
    return { bytes, byteLength: bytes.byteLength, mime, sha256, filename };
  };

  try {
    checkDeadline();
    checkAbort();
    const data = await readExportData(kind, controller.signal);
    checkDeadline();
    checkAbort();
    if (kind === 'backup') {
      if (data.kind !== 'backup') throw new ExportError(500);
      if (data.snapshot.byteLength > MAX_DB_SNAPSHOT_BYTES) throw new ExportError(413);
      const bytes = encodeBackup(data);
      checkDeadline();
      checkAbort();
      return finalize(bytes, 'application/zip', 'backup');
    }
    if (data.kind !== 'csv') throw new ExportError(500);
    const bytes = encodeCsvSegments(data.segments);
    checkDeadline();
    checkAbort();
    return finalize(bytes, 'text/csv; charset=utf-8', 'anki');
  } catch (error) {
    if (error instanceof ExportError) throw error;
    if (deadlineTripped || performance.now() - start >= EXPORT_DEADLINE_MS) throw new ExportError(504);
    if (signal.aborted) throw new ExportError(500);
    if (error instanceof FormatError) throw new ExportError(error.reason === 'limit' ? 413 : 500);
    if (error instanceof ExportSnapshotError) {
      if (error.reason === 'limit') throw new ExportError(413);
      if (error.reason === 'aborted') throw new ExportError(500);
      throw new ExportError(500);
    }
    throw new ExportError(500);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', onAbort);
    if (activeToken === token) activeToken = null;
  }
}
