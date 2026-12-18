// @vitest-environment node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { and, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { t } from '@/copy/zh-CN';
import { openDatabase, type Db } from '@/lib/db/client';
import { cards } from '@/lib/db/schema';
import {
  createSource,
  finishRun,
  getRun,
  getSource,
  startRun,
  updateSource,
} from '@/lib/db/repo';
import { FakeModelClient } from './client';
import { executePipeline, type PipelineInput } from './pipeline';
import { BrowserRenderError, type RenderedPage } from '@/lib/ingest/browser-render';
import { extractWeb } from '@/lib/ingest/extract-web';
import { getImportView } from '@/lib/view/live-import';
import type { LogLine } from '@/lib/view/types';

let dir: string;
let db: Db;

const url = 'https://example.dev/page';
const longParagraph = '这是一段用于验证浏览器渲染提取与后续流程的中文正文，内容足够长，能够超过两百个非空白字符的判断门槛。'
  + '正文会进入分类、萃取、引用校验与课程页生成步骤，所有模型调用都使用仓库中的假客户端样例，不访问外网。'
  + '继续补充浏览器渲染后的页面正文，覆盖章节切分与卡片生成过程，确保成功后产出待审草稿。'
  + '再补充一段说明：浏览器尝试成功后按照实际步骤记录日志，后续失败按实际出错步骤报告。';
const articleHtml = `<html><head><title>浏览器样例文章</title></head><body><article><h1>浏览器样例文章</h1>
  <h2>第一节</h2><p>${longParagraph}</p>
  <h2>第二节</h2><p>${longParagraph}SECRET-BODY-MARKER</p></article></body></html>`;
const input: PipelineInput = { mode: 'link', url, deckId: null, kind: 'auto', size: 'standard' };

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shixi-pipeline-browser-'));
  db = openDatabase(path.join(dir, 'test.db'));
});

afterEach(() => {
  db.$client.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

function fakeClient(extra: ConstructorParameters<typeof FakeModelClient>[0] = {}) {
  return new FakeModelClient({
    fixtureDir: 'test/fixtures/model',
    classifyFixture: 'classify-article',
    distillFixture: 'distill-article',
    ...extra,
  });
}

function failedSource(reason: 'login' | 'thin') {
  const source = createSource({
    kind: 'web',
    title: url,
    url,
    status: 'failed',
    failReason: reason,
    options: { deck: 'auto', kind: 'auto', size: 'standard' },
  }, db);
  const run = startRun(source.id, db);
  const log: LogLine[] = reason === 'thin'
    ? [
      { step: 'fetch', status: 'ok', detail: t('import.log.fetch', { name: 'page', kb: '1.0' }), seconds: 0.4 },
      { step: 'extract', status: 'err', detail: t('import.log.err.thin', { chars: '12' }), seconds: 0.1 },
    ]
    : [{ step: 'fetch', status: 'err', detail: t('import.log.err.login', { status: '403' }), seconds: 1.4 }];
  finishRun(run.id, { status: 'failed', seconds: reason === 'thin' ? 0.5 : 1.4, log }, db);
  return { source, log };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => { resolve = res; });
  return { promise, resolve };
}

function pendingCards(sourceId: string) {
  return db.select().from(cards).where(and(eq(cards.sourceId, sourceId), eq(cards.status, 'pending'))).all();
}

describe('P1-06 browser pipeline', () => {
  it('P106-01/P106-03 streams the browser running detail, then succeeds through drafts', async () => {
    const { source, log } = failedSource('thin');
    const browserRun = startRun(source.id, db, 'browser');
    updateSource(source.id, { status: 'running', failReason: null, progress: 0 }, db);
    const render = deferred<RenderedPage>();
    const pipeline = executePipeline(source.id, browserRun.id, input, {
      db,
      client: fakeClient(),
      browser: { restore: { reason: 'thin', log }, render: () => render.promise },
    });

    const duringRun = getRun(browserRun.id, db)!;
    expect(duringRun.kind).toBe('browser');
    expect(duringRun.log).toEqual([{ step: 'fetch', status: 'run', detail: t('import.log.browser.running') }]);
    const duringView = getImportView(source.id, db);
    expect(duringView.phase).toBe('running');
    expect(duringView.log[0]).toMatchObject({ step: 'fetch', status: 'run', detail: t('import.log.browser.running') });

    render.resolve({ status: 200, finalUrl: url, html: articleHtml });
    await pipeline;

    const expected = extractWeb(articleHtml, url);
    const finished = getRun(browserRun.id, db)!;
    expect(finished.status).toBe('done');
    expect(finished.log.map((line) => line.step)).toEqual(['fetch', 'extract', 'classify', 'distill', 'verify', 'lesson']);
    expect(finished.log[0]).toMatchObject({ step: 'fetch', status: 'ok', detail: t('import.log.browser.done') });
    expect(typeof finished.log[0]!.seconds).toBe('number');
    expect(finished.log[1]).toMatchObject({
      step: 'extract',
      status: 'ok',
      detail: t('import.log.extract.web', {
        chars: String(expected.chars), sections: String(expected.sections.length),
      }),
    });
    expect(JSON.stringify(finished.log)).not.toContain('SECRET-BODY-MARKER');
    expect(getSource(source.id, db)).toMatchObject({ status: 'review', progress: 100, failReason: null });
    expect(pendingCards(source.id).length).toBeGreaterThan(0);
    const view = getImportView(source.id, db);
    expect(view.phase).toBe('review');
    expect(view.browserAction).toBeUndefined();
  });

  it.each([
    ['login unavailable', 'login', async (): Promise<RenderedPage> => { throw new BrowserRenderError('unavailable'); }],
    ['login timeout', 'login', async (): Promise<RenderedPage> => { throw new BrowserRenderError('timeout'); }],
    ['login http 403', 'login', async (): Promise<RenderedPage> => ({ status: 403, finalUrl: url, html: '<html></html>' })],
    ['login challenge', 'login', async (): Promise<RenderedPage> => ({
      status: 200, finalUrl: url,
      html: '<html><head><title>Just a moment...</title></head><body>Checking your browser before accessing.</body></html>',
    })],
    ['thin render 403 cross', 'thin', async (): Promise<RenderedPage> => ({ status: 403, finalUrl: url, html: '' })],
    ['thin still short', 'thin', async (): Promise<RenderedPage> => ({
      status: 200, finalUrl: url, html: '<html><body><p>浏览器里依然只有很短的正文</p></body></html>',
    })],
    ['thin generic error', 'thin', async (): Promise<RenderedPage> => { throw new Error('boom'); }],
  ] as const)('P106-02 restores the original failure for %s', async (_name, reason, render) => {
    const { source, log } = failedSource(reason);
    const browserRun = startRun(source.id, db, 'browser');
    updateSource(source.id, { status: 'running', failReason: null, progress: 0 }, db);
    await executePipeline(source.id, browserRun.id, input, {
      db,
      client: fakeClient(),
      browser: { restore: { reason, log }, render },
    });

    const expectedLog = log.map((line, index) => index === log.length - 1 ? { ...line, browserFailed: true } : { ...line });
    const finished = getRun(browserRun.id, db)!;
    expect(finished.status).toBe('failed');
    expect(finished.log).toEqual(expectedLog);
    expect(typeof finished.seconds).toBe('number');
    expect(JSON.stringify(finished.log)).not.toContain('很短的正文');
    expect(getSource(source.id, db)).toMatchObject({ status: 'failed', failReason: reason });
    expect(pendingCards(source.id)).toHaveLength(0);

    const view = getImportView(source.id, db);
    expect(view.phase).toBe('error');
    expect(view.error).toEqual({ reason });
    expect(view.summary).toEqual({ kind: 'stopped' });
    expect(view.browserAction).toBeUndefined();
    expect(view.log.at(-1)).toMatchObject({ status: 'err', browserFailed: true });
    expect(view.log.at(-1)!.detail).toBe(log.at(-1)!.detail);
  });

  it.each([
    ['api', { failOn: 'classify' as const, failCode: '500' }, 'classify', t('import.log.err.api', { code: '500' })],
    ['empty', { distillFixture: 'distill-empty' as const }, 'distill', t('import.log.err.empty')],
  ])('P106-02 reports the actual later %s failure after a successful browser extraction', async (reason, extra, step, detail) => {
    const { source, log } = failedSource('login');
    const browserRun = startRun(source.id, db, 'browser');
    updateSource(source.id, { status: 'running', failReason: null, progress: 0 }, db);
    await executePipeline(source.id, browserRun.id, input, {
      db,
      client: fakeClient(extra),
      browser: {
        restore: { reason: 'login', log },
        render: async () => ({ status: 200, finalUrl: url, html: articleHtml }),
      },
    });
    const finished = getRun(browserRun.id, db)!;
    expect(finished.status).toBe('failed');
    expect(finished.log[0]).toMatchObject({ step: 'fetch', status: 'ok', detail: t('import.log.browser.done') });
    expect(finished.log[1]).toMatchObject({ step: 'extract', status: 'ok' });
    expect(finished.log.at(-1)).toMatchObject({ step, status: 'err', detail });
    expect(finished.log.at(-1)).not.toHaveProperty('browserFailed');
    expect(getSource(source.id, db)).toMatchObject({ status: 'failed', failReason: reason });
    expect(pendingCards(source.id)).toHaveLength(0);
    const view = getImportView(source.id, db);
    expect(view.error).toEqual({ reason });
    expect(view.browserAction).toBeUndefined();
  });
});
