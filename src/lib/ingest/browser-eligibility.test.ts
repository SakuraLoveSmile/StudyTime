import { expect, it } from 'vitest';
import type { Run, Source } from '@/lib/db/schema';
import type { LogLine } from '@/lib/view/types';
import { canOfferBrowserAttempt } from './browser-eligibility';

type SourcePick = Pick<Source, 'kind' | 'status' | 'failReason' | 'url'>;
type RunPick = Pick<Run, 'kind' | 'status' | 'browserAttemptedAt' | 'log'>;

const failedRun = (lines: LogLine[], overrides: Partial<RunPick> = {}): RunPick => ({
  kind: 'import',
  status: 'failed',
  browserAttemptedAt: null,
  log: lines,
  ...overrides,
});

const loginRun = failedRun([{ step: 'fetch', status: 'err', detail: 'HTTP 403 · 页面可能需要登录', seconds: 1.4 }]);
const thinRun = failedRun([
  { step: 'fetch', status: 'ok', detail: 'page · 1.0 KB', seconds: 0.4 },
  { step: 'extract', status: 'err', detail: '正文只有 12 字', seconds: 0.1 },
]);
const webLogin: SourcePick = { kind: 'web', status: 'failed', failReason: 'login', url: 'https://example.dev/page' };
const webThin: SourcePick = { kind: 'web', status: 'failed', failReason: 'thin', url: 'https://example.dev/page' };

it('P106-03 offers the browser action only for a fresh ordinary thin/login link failure', () => {
  expect(canOfferBrowserAttempt(webLogin, loginRun, false)).toBe(true);
  expect(canOfferBrowserAttempt(webThin, thinRun, false)).toBe(true);
  expect(canOfferBrowserAttempt(webLogin, loginRun, true)).toBe(false);
  expect(canOfferBrowserAttempt({ ...webLogin, status: 'running' }, null, true)).toBe(false);
  expect(canOfferBrowserAttempt({ ...webLogin, status: 'review' }, loginRun, false)).toBe(false);
  expect(canOfferBrowserAttempt({ ...webLogin, url: null }, loginRun, false)).toBe(false);
  expect(canOfferBrowserAttempt({ ...webLogin, kind: 'pdf' }, loginRun, false)).toBe(false);
  expect(canOfferBrowserAttempt({ ...webLogin, kind: 'text' }, loginRun, false)).toBe(false);
  expect(canOfferBrowserAttempt(webLogin, failedRun(loginRun.log, { browserAttemptedAt: 'now' }), false)).toBe(false);
  expect(canOfferBrowserAttempt(webLogin, failedRun(loginRun.log, { kind: 'browser' }), false)).toBe(false);
  expect(canOfferBrowserAttempt(webLogin, failedRun(loginRun.log, { status: 'done' }), false)).toBe(false);
  expect(canOfferBrowserAttempt(webLogin, thinRun, false)).toBe(false);
  expect(canOfferBrowserAttempt(webThin, loginRun, false)).toBe(false);
  expect(canOfferBrowserAttempt(webLogin, failedRun([{ step: 'fetch', status: 'err', detail: 'HTTP 403', browserFailed: true }]), false)).toBe(false);
});

it.each(['noKey', 'unreachable', 'tooLarge', 'scanned', 'api', 'empty', 'unexpected'] as const)(
  'P106-03 never offers the browser action for %s failures',
  (reason) => {
    const source: SourcePick = { kind: 'web', status: 'failed', failReason: reason, url: 'https://example.dev/page' };
    const run = failedRun([{ step: 'fetch', status: 'err', detail: reason, seconds: 0.2 }]);
    expect(canOfferBrowserAttempt(source, run, false)).toBe(false);
  },
);
