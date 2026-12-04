import { IngestError, httpFailure, networkFailure } from './errors';

/** 15 秒超时（OD7）。 */
export const FETCH_TIMEOUT_MS = 15_000;
/** 响应体上限 5 MB。 */
export const MAX_RESPONSE_BYTES = 5 * 1024 * 1024;
/** 桌面浏览器 User-Agent（OD7）。 */
export const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export interface FetchedPage {
  status: number;
  /** 跟随重定向之后的地址。 */
  finalUrl: string;
  html: string;
  bytes: number;
}

export type FetchImpl = (input: string, init?: RequestInit) => Promise<Response>;

function charsetOf(contentType: string | null): string {
  const match = /charset=([\w-]+)/i.exec(contentType ?? '');
  return match?.[1] ?? 'utf-8';
}

function decode(bytes: Uint8Array, charset: string): string {
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}

async function readBody(response: Response): Promise<{ html: string; bytes: number }> {
  const charset = charsetOf(response.headers.get('content-type'));
  if (!response.body) {
    const whole = new Uint8Array(await response.arrayBuffer());
    const capped = whole.subarray(0, MAX_RESPONSE_BYTES);
    return { html: decode(capped, charset), bytes: capped.byteLength };
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (total < MAX_RESPONSE_BYTES) {
    const { done, value } = await reader.read();
    if (done) break;
    const room = MAX_RESPONSE_BYTES - total;
    const piece = value.byteLength > room ? value.subarray(0, room) : value;
    chunks.push(piece);
    total += piece.byteLength;
    if (piece.byteLength < value.byteLength) {
      await reader.cancel();
      break;
    }
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { html: decode(body, charset), bytes: total };
}

/** 服务端抓取网页：跟随重定向、桌面 UA、15 秒超时、5 MB 上限（OD7）。 */
export async function fetchPage(
  url: string,
  fetchImpl: FetchImpl = (input, init) => globalThis.fetch(input, init),
): Promise<FetchedPage> {
  const timeoutAt = Date.now() + FETCH_TIMEOUT_MS;
  let response: Response;
  try {
    response = await fetchImpl(url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: {
        'user-agent': BROWSER_USER_AGENT,
        accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8',
      },
    });
  } catch (error) {
    throw new IngestError(networkFailure(timedOut(error, timeoutAt)));
  }
  if (response.status >= 400) throw new IngestError(httpFailure(response.status));
  try {
    const { html, bytes } = await readBody(response);
    return { status: response.status, finalUrl: response.url || url, html, bytes };
  } catch (error) {
    throw new IngestError(networkFailure(timedOut(error, timeoutAt)));
  }
}

function timedOut(error: unknown, timeoutAt: number): boolean {
  if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) return true;
  return Date.now() >= timeoutAt;
}