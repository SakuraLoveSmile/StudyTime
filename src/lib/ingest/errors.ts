import type { CopyKey } from '@/copy/zh-CN';
import type { FailReason, Step } from '@/lib/view/types';

export type LogDetailKey =
  | 'import.log.err.login'
  | 'import.log.err.network'
  | 'import.log.err.timeout'
  | 'import.log.err.http'
  | 'import.log.err.tooLarge'
  | 'import.log.err.scanned'
  | 'import.log.err.thin';

/** SPEC §5.9：失败原因、出错的步骤、日志详情键与参数、短原因键。 */
export interface IngestFailure {
  reason: FailReason;
  step: Step;
  detailKey: LogDetailKey;
  detailVars: Record<string, string>;
  shortReasonKey: CopyKey;
}

export class IngestError extends Error {
  readonly failure: IngestFailure;

  constructor(failure: IngestFailure) {
    super(failure.detailKey);
    this.name = 'IngestError';
    this.failure = failure;
  }
}

export function isIngestError(error: unknown): error is IngestError {
  return error instanceof IngestError;
}

function failure(reason: FailReason, step: Step, detailKey: LogDetailKey, detailVars: Record<string, string> = {}): IngestFailure {
  return { reason, step, detailKey, detailVars, shortReasonKey: `source.reason.${reason}` };
}

export function loginFailure(status: number): IngestFailure {
  return failure('login', 'fetch', 'import.log.err.login', { status: String(status) });
}

/** 401、403 是登录墙，其余 ≥ 400 归到打不开（SPEC §5.9）。 */
export function httpFailure(status: number): IngestFailure {
  if (status === 401 || status === 403) return loginFailure(status);
  return failure('unreachable', 'fetch', 'import.log.err.http', { status: String(status) });
}

/** 网络错误与 15 秒超时都归到 unreachable，只是日志详情不同。 */
export function networkFailure(timedOut: boolean): IngestFailure {
  return timedOut
    ? failure('unreachable', 'fetch', 'import.log.err.timeout')
    : failure('unreachable', 'fetch', 'import.log.err.network');
}

export function tooLargeFailure(pages: number, bytes: number): IngestFailure {
  return failure('tooLarge', 'read', 'import.log.err.tooLarge', {
    pages: String(pages),
    mb: (bytes / 1_000_000).toFixed(1),
  });
}

export function scannedFailure(): IngestFailure {
  return failure('scanned', 'extract', 'import.log.err.scanned');
}

export function thinFailure(chars: number): IngestFailure {
  return failure('thin', 'extract', 'import.log.err.thin', { chars: String(chars) });
}