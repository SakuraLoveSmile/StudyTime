// @vitest-environment node
import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { BROWSER_USER_AGENT, FETCH_TIMEOUT_MS, MAX_RESPONSE_BYTES, fetchPage, type FetchImpl } from './fetch';
import { isIngestError } from './errors';

function htmlResponse(body: string, init: { status?: number; url?: string; contentType?: string } = {}): Response {
  const response = new Response(body, {
    status: init.status ?? 200,
    headers: { 'content-type': init.contentType ?? 'text/html; charset=utf-8' },
  });
  if (init.url) Object.defineProperty(response, 'url', { value: init.url });
  return response;
}

function failureOf(error: unknown) {
  if (!isIngestError(error)) throw error;
  return error.failure;
}

it('returns the status, final URL, body and byte count', async () => {
  const fetchImpl = vi.fn<FetchImpl>(async () =>
    htmlResponse('<html>你好</html>', { status: 200, url: 'https://example.dev/final' }),
  );
  const page = await fetchPage('https://example.dev/start', fetchImpl);
  expect(page).toEqual({
    status: 200,
    finalUrl: 'https://example.dev/final',
    html: '<html>你好</html>',
    bytes: new TextEncoder().encode('<html>你好</html>').length,
  });
  const init = fetchImpl.mock.calls[0]![1]!;
  expect(init.redirect).toBe('follow');
  expect((init.headers as Record<string, string>)['user-agent']).toBe(BROWSER_USER_AGENT);
  expect(init.signal).toBeInstanceOf(AbortSignal);
});

it('5.9 maps 401 and 403 to the login reason', async () => {
  const loginWall = readFileSync('test/fixtures/ingest/login-wall.html', 'utf8');
  for (const status of [401, 403]) {
    const fetchImpl: FetchImpl = async () => htmlResponse(loginWall, { status });
    const error = await fetchPage('https://example.dev/private', fetchImpl).catch((reason: unknown) => reason);
    expect(failureOf(error)).toMatchObject({
      reason: 'login',
      step: 'fetch',
      detailKey: 'import.log.err.login',
      detailVars: { status: String(status) },
      shortReasonKey: 'source.reason.login',
    });
  }
});

it('5.9 maps other HTTP errors to the unreachable reason with the status', async () => {
  const fetchImpl: FetchImpl = async () => htmlResponse('', { status: 500 });
  const error = await fetchPage('https://example.dev/broken', fetchImpl).catch((reason: unknown) => reason);
  expect(failureOf(error)).toMatchObject({
    reason: 'unreachable',
    step: 'fetch',
    detailKey: 'import.log.err.http',
    detailVars: { status: '500' },
    shortReasonKey: 'source.reason.unreachable',
  });
});

it('5.9 maps a network error to the unreachable reason', async () => {
  const fetchImpl: FetchImpl = async () => {
    throw new TypeError('fetch failed');
  };
  const error = await fetchPage('https://example.dev/down', fetchImpl).catch((reason: unknown) => reason);
  expect(failureOf(error)).toMatchObject({ reason: 'unreachable', detailKey: 'import.log.err.network' });
});

it('5.9 maps the 15 second timeout to the unreachable reason', async () => {
  expect(FETCH_TIMEOUT_MS).toBe(15_000);
  const fetchImpl: FetchImpl = async () => {
    throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
  };
  const error = await fetchPage('https://example.dev/slow', fetchImpl).catch((reason: unknown) => reason);
  expect(failureOf(error)).toMatchObject({ reason: 'unreachable', detailKey: 'import.log.err.timeout' });
});

it('caps the response body at 5 MB', async () => {
  const body = 'a'.repeat(MAX_RESPONSE_BYTES + 1024);
  const fetchImpl: FetchImpl = async () => htmlResponse(body);
  const page = await fetchPage('https://example.dev/huge', fetchImpl);
  expect(page.bytes).toBe(MAX_RESPONSE_BYTES);
  expect(page.html.length).toBe(MAX_RESPONSE_BYTES);
});