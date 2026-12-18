import { parseHTML } from 'linkedom';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import { nonWhitespaceChars } from './normalize';

/** 浏览器尝试独立总限时（SPEC §5.7-4）：从启动到取得可提取的渲染结果合计 30 秒。 */
export const BROWSER_RENDER_TIMEOUT_MS = 30_000;

export interface RenderedPage {
  status: number;
  finalUrl: string;
  html: string;
}

export type BrowserRenderErrorKind = 'timeout' | 'http' | 'unavailable' | 'navigation';

export class BrowserRenderError extends Error {
  readonly kind: BrowserRenderErrorKind;
  readonly status?: number;

  constructor(kind: BrowserRenderErrorKind, status?: number, options?: { cause?: unknown }) {
    super(`browser render ${kind}${status === undefined ? '' : ` (${status})`}`, options);
    this.name = 'BrowserRenderError';
    this.kind = kind;
    this.status = status;
  }
}

export type BrowserLauncher = (options: { timeout: number }) => Promise<Browser>;

export interface BrowserRenderOptions {
  /** Defaults to BROWSER_RENDER_TIMEOUT_MS (30 s); tests may inject a shorter budget. */
  timeoutMs?: number;
  now?: () => number;
  /** Test seam; production always launches local headless Chromium. */
  launch?: BrowserLauncher;
}

export type BrowserRenderer = (url: string, options?: BrowserRenderOptions) => Promise<RenderedPage>;

const defaultLaunch: BrowserLauncher = (options) => chromium.launch({ headless: true, timeout: options.timeout });

function classifyError(
  error: unknown,
  remaining: () => number,
  fallback: BrowserRenderErrorKind,
): BrowserRenderError {
  if (error instanceof BrowserRenderError) return error;
  if ((error instanceof Error && error.name === 'TimeoutError') || remaining() <= 0) {
    return new BrowserRenderError('timeout', undefined, { cause: error });
  }
  return new BrowserRenderError(fallback, undefined, { cause: error });
}

/**
 * P1-06 browser fetch: launch an isolated local headless Chromium for one page,
 * always closing the browser in finally. No user data, storage state, cookies or
 * credentials are ever read or reused (SPEC §5.7-3/4).
 */
export async function renderPageWithBrowser(
  url: string,
  options: BrowserRenderOptions = {},
): Promise<RenderedPage> {
  const timeoutMs = options.timeoutMs ?? BROWSER_RENDER_TIMEOUT_MS;
  const now = options.now ?? Date.now;
  const deadline = now() + timeoutMs;
  const remaining = () => Math.max(0, deadline - now());
  const launch = options.launch ?? defaultLaunch;
  let browser: Browser | undefined;
  let abandoned = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const deadlinePromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new BrowserRenderError('timeout')), timeoutMs);
  });

  const work = async (): Promise<RenderedPage> => {
    if (remaining() <= 0) throw new BrowserRenderError('timeout');
    const launching = launch({ timeout: remaining() });
    launching.then(
      (opened) => { if (abandoned) void opened.close().catch(() => {}); },
      () => {},
    );
    try {
      browser = await launching;
    } catch (error) {
      throw classifyError(error, remaining, 'unavailable');
    }
    if (remaining() <= 0) throw new BrowserRenderError('timeout');
    let context: BrowserContext;
    try {
      // A brand-new context with default options: no storageState, cookies or user profile.
      context = await browser.newContext();
    } catch (error) {
      throw classifyError(error, remaining, 'unavailable');
    }
    let page: Page;
    try {
      page = await context.newPage();
      page.setDefaultTimeout(Math.max(1, remaining()));
      page.setDefaultNavigationTimeout(Math.max(1, remaining()));
    } catch (error) {
      throw classifyError(error, remaining, 'unavailable');
    }
    let response;
    try {
      response = await page.goto(url, { waitUntil: 'load', timeout: Math.max(1, remaining()) });
    } catch (error) {
      throw classifyError(error, remaining, 'navigation');
    }
    const settle = Math.min(1_500, remaining());
    if (settle > 0) await page.waitForLoadState('networkidle', { timeout: settle }).catch(() => {});
    if (remaining() <= 0) throw new BrowserRenderError('timeout');
    const status = response?.status() ?? 0;
    if (status >= 400) throw new BrowserRenderError('http', status);
    let html: string;
    try {
      html = await page.content();
    } catch (error) {
      throw classifyError(error, remaining, 'navigation');
    }
    if (remaining() <= 0) throw new BrowserRenderError('timeout');
    return { status, finalUrl: page.url() || url, html };
  };

  try {
    return await Promise.race([work(), deadlinePromise]);
  } catch (error) {
    if (error instanceof BrowserRenderError) throw error;
    if (remaining() <= 0) throw new BrowserRenderError('timeout', undefined, { cause: error });
    throw new BrowserRenderError('navigation', undefined, { cause: error });
  } finally {
    abandoned = true;
    if (timer !== undefined) clearTimeout(timer);
    if (browser) await browser.close().catch(() => {});
  }
}

const STRONG_TITLE = /^(?:just a moment|attention required|checking your browser|verify you are human|security check|access denied|请完成(?:安全)?验证|安全验证|人机验证|滑动验证|验证中心)/iu;
const CHALLENGE_PHRASES = /(?:verify (?:that )?you are (?:a )?human|checking (?:your browser|if the site connection is secure)|enable javascript and cookies to continue|complete the (?:security )?check|just a moment\.\.\.|please complete the verification|请完成(?:安全)?验证|人机验证|滑动(?:拼图)?验证|输入验证码|访问过于频繁)/iu;
const STRUCTURAL_MARKERS = [
  'cf-chl-', 'cf_chl_', 'challenge-platform', 'cf-turnstile', 'cf-browser-verification',
  'challenge-form', 'g-recaptcha', 'h-captcha', 'recaptcha/api', 'geetest',
];

/** Conservative detection of login walls and common verification/challenge pages. */
export function isChallengeOrLoginPage(html: string): boolean {
  const { document } = parseHTML(html);
  const doc = document as unknown as Document;
  const title = doc.querySelector('title')?.textContent?.trim() ?? '';
  if (STRONG_TITLE.test(title)) return true;

  const text = doc.body?.textContent ?? '';
  const chars = nonWhitespaceChars(text);
  const lower = html.toLowerCase();

  const hasPassword = doc.querySelectorAll('input[type="password"]').length > 0;
  if (hasPassword && chars < 1_500) return true;

  if (chars < 1_200 && CHALLENGE_PHRASES.test(`${title}\n${text}`)) return true;
  if (chars < 2_000 && STRUCTURAL_MARKERS.some((marker) => lower.includes(marker))) return true;
  return false;
}
