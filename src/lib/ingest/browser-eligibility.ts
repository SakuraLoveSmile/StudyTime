import type { Run, Source } from '@/lib/db/schema';

/**
 * P1-06 eligibility (SPEC §5.7-1/2): only the latest ordinary link failure with
 * reason thin/login, still same source and link, with no running job and no
 * browser attempt claimed yet for that failed run.
 */
export function canOfferBrowserAttempt(
  source: Pick<Source, 'kind' | 'status' | 'failReason' | 'url'>,
  run: Pick<Run, 'kind' | 'status' | 'browserAttemptedAt' | 'log'> | null,
  jobRunning: boolean,
): boolean {
  if (jobRunning) return false;
  if (source.kind !== 'web' || !source.url) return false;
  if (source.status !== 'failed') return false;
  if (source.failReason !== 'thin' && source.failReason !== 'login') return false;
  if (!run || run.status !== 'failed' || run.kind !== 'import' || run.browserAttemptedAt !== null) return false;
  const failed = run.log.findLast((line) => line.status === 'err');
  if (!failed || failed.browserFailed) return false;
  const expectedStep = source.failReason === 'thin' ? 'extract' : 'fetch';
  return failed.step === expectedStep;
}

export type BrowserBlockedReason =
  | 'notFound'
  | 'running'
  | 'notEligible';

export function browserBlockedReason(
  source: Pick<Source, 'kind' | 'status' | 'failReason' | 'url'> | null,
  run: Pick<Run, 'kind' | 'status' | 'browserAttemptedAt' | 'log'> | null,
  jobRunning: boolean,
): BrowserBlockedReason | null {
  if (!source) return 'notFound';
  if (jobRunning || source.status === 'running') return 'running';
  if (canOfferBrowserAttempt(source, run, jobRunning)) return null;
  return 'notEligible';
}
