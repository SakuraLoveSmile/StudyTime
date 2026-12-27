// @vitest-environment node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { and, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type Db } from '@/lib/db/client';
import { cards, runs } from '@/lib/db/schema';
import { createSource, getLesson, getSource, getSourceText, insertDrafts, startRun } from '@/lib/db/repo';
import { IngestError, scannedFailure } from '@/lib/ingest/errors';
import { FakeModelClient, type ModelClient } from './client';
import { executePipeline, type PipelineInput } from './pipeline';
import { ZERO_USAGE } from './pricing';

const now = new Date(2026, 12, 7, 9);
const text = [
  'TCP 三次握手建立连接，客户端发送 SYN，服务端回复 SYN-ACK，客户端再发送 ACK。',
  'HTTP 缓存分为强缓存和协商缓存，强缓存直接使用本地副本，协商缓存会向服务器确认。',
  'CDN 边缘节点未命中时回源，回源会带来额外的延迟与源站压力。',
].join('\n\n') + '\n\n' + '学习资料继续补充更多细节。'.repeat(10);

let dir: string;
let db: Db;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shixi-pipeline-'));
  db = openDatabase(path.join(dir, 'test.db'));
});

afterEach(() => {
  db.$client.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

function source(input: PipelineInput) {
  const row = createSource({
    deckId: input.deckId ?? null,
    kind: input.mode === 'link' ? 'web' : input.mode,
    title: input.mode === 'link' ? '页面' : '资料',
    url: input.url ?? null,
    fileName: input.fileName ?? null,
    status: 'running',
    options: { deck: input.deckId ?? 'auto', kind: input.kind, size: input.size },
  }, db);
  const run = startRun(row.id, db);
  return { row, run };
}

const base = { mode: 'text' as const, text, kind: 'auto' as const, size: 'standard' as const };

function failureOf(runId: string) {
  const run = db.select().from(runs).where(eq(runs.id, runId)).get()!;
  return { run, last: run.log.at(-1) };
}

describe('pipeline success', () => {
  it('runs text mode end to end with fake model, drafts, lesson and progress', async () => {
    const { row, run } = source(base);
    const seen: number[] = [];
    await executePipeline(row.id, run.id, base, {
      db,
      client: new FakeModelClient({ fixtureDir: 'test/fixtures/model', classifyFixture: 'classify-article', distillFixture: 'distill-article' }),
      now: () => now,
      notify: () => seen.push(getSource(row.id, db)!.progress),
    });
    const after = getSource(row.id, db)!;
    expect(after).toMatchObject({ status: 'review', progress: 100, material: 'article' });
    expect(after.deckId).toBeTruthy();
    expect(getSourceText(row.id, db)?.text).toContain('TCP 三次握手');
    const finished = db.select().from(runs).where(eq(runs.id, run.id)).get()!;
    expect(finished.status).toBe('done');
    expect(finished.costUsd).toBeGreaterThan(0);
    expect(finished.log.map((line) => line.step)).toEqual(['extract', 'classify', 'distill', 'verify', 'lesson']);
    expect(finished.log.every((line) => line.status === 'ok' || line.status === 'warn')).toBe(true);
    const drafted = db.select().from(cards).where(and(eq(cards.sourceId, row.id), eq(cards.status, 'pending'))).all();
    expect(drafted.length).toBeGreaterThan(0);
    expect(drafted.every((card) => card.quoteVerified && card.lessonSectionId)).toBe(true);
    expect(seen).toEqual(expect.arrayContaining([10, 95, 100]));
    expect([...new Set(seen)].some((value) => value > 10 && value < 95)).toBe(true);
  });

  it('opens a PDF once and completes PDF mode from pdfData', async () => {
    const input: PipelineInput = { ...base, mode: 'pdf', fileName: 'text.pdf', text: undefined };
    const { row, run } = source(input);
    const pdfData = new Uint8Array(fs.readFileSync('test/fixtures/ingest/text.pdf'));
    await executePipeline(row.id, run.id, input, {
      db,
      pdfData,
      client: new FakeModelClient({
        fixtureDir: 'test/fixtures/model', classifyFixture: 'classify-article', distillFixture: 'distill-article',
      }),
    });
    const after = getSource(row.id, db)!;
    expect(after).toMatchObject({ status: 'review', progress: 100 });
    expect(after.failReason).toBeNull();
    const finished = db.select().from(runs).where(eq(runs.id, run.id)).get()!;
    expect(finished.status).toBe('done');
    expect(finished.log.map((line) => line.step)).toEqual(['read', 'extract', 'classify', 'distill', 'verify', 'lesson']);
    expect(finished.log.every((line) => line.status === 'ok' || line.status === 'warn')).toBe(true);
    const drafted = db.select().from(cards).where(and(eq(cards.sourceId, row.id), eq(cards.status, 'pending'))).all();
    expect(drafted.length).toBeGreaterThan(0);
    expect(drafted.every((card) => card.quoteVerified)).toBe(true);
  });

  it.each(['SyntaxError', 'ZodError'])(
    'falls back to source lesson sections when the lesson output raises %s',
    async (code) => {
      const multi = '## 第一节\n' + text + '\n\n## 第二节\n' + text;
      const input: PipelineInput = { ...base, text: multi };
      const { row, run } = source(input);
      await executePipeline(row.id, run.id, input, {
        db,
        client: new FakeModelClient({
          fixtureDir: 'test/fixtures/model', classifyFixture: 'classify-article',
          distillFixture: 'distill-article', failOn: 'lesson', failCode: code,
        }),
      });
      const after = getSource(row.id, db)!;
      expect(after).toMatchObject({ status: 'review', progress: 100 });
      expect(after.failReason).toBeNull();
      const finished = db.select().from(runs).where(eq(runs.id, run.id)).get()!;
      expect(finished.status).toBe('done');
      expect(finished.log.every((line) => line.status !== 'err')).toBe(true);
      const lessonLine = finished.log.find((line) => line.step === 'lesson')!;
      expect(lessonLine.status).toBe('warn');
      expect(lessonLine.detail).toContain('回退');
      const lesson = getLesson(row.id, db)!;
      expect(lesson.summary).toHaveLength(3);
      expect(lesson.sections.map((section) => section.title)).toEqual(['第一节', '第二节']);
      const drafted = db.select().from(cards).where(and(eq(cards.sourceId, row.id), eq(cards.status, 'pending'))).all();
      expect(drafted.length).toBeGreaterThan(0);
      expect(drafted.every((card) => card.lessonSectionId)).toBe(true);
    },
  );

  it('keeps a parsed lesson summary when only the lesson sections are invalid', async () => {
    const { row, run } = source(base);
    const inner = new FakeModelClient({
      fixtureDir: 'test/fixtures/model', classifyFixture: 'classify-article', distillFixture: 'distill-article',
    });
    const custom: ModelClient = {
      requiresKey: false,
      classify: (input) => inner.classify(input),
      distill: (input) => inner.distill(input),
      followup: (input) => inner.followup(input),
      lesson: async () => ({
        data: { summary: ['自定总结一', '自定总结二', '自定总结三'], sections: [] },
        usage: ZERO_USAGE,
      }),
    };
    await executePipeline(row.id, run.id, base, { db, client: custom });
    expect(getSource(row.id, db)).toMatchObject({ status: 'review', progress: 100 });
    const finished = db.select().from(runs).where(eq(runs.id, run.id)).get()!;
    expect(finished.log.find((line) => line.step === 'lesson')?.status).toBe('warn');
    expect(getLesson(row.id, db)?.summary).toEqual(['自定总结一', '自定总结二', '自定总结三']);
  });
});

describe('pipeline quote verification', () => {
  it('5.10 keeps unverified quotes as pending drafts and logs warn', async () => {
    const { row, run } = source(base);
    await executePipeline(row.id, run.id, base, {
      db,
      client: new FakeModelClient({
        fixtureDir: 'test/fixtures/model', classifyFixture: 'classify-article',
        distillFixture: 'distill-mismatch', keepQuotes: true,
      }),
    });
    const finished = db.select().from(runs).where(eq(runs.id, run.id)).get()!;
    const verify = finished.log.find((line) => line.step === 'verify')!;
    expect(verify.status).toBe('warn');
    expect(verify.detail).toContain('0/2');
    const drafted = db.select().from(cards).where(eq(cards.sourceId, row.id)).all();
    expect(drafted.length).toBe(2);
    expect(drafted.every((card) => !card.quoteVerified)).toBe(true);
    expect(drafted.every((card) => card.quoteBefore === '' && card.quoteAfter === '')).toBe(true);
  });
});

describe('pipeline failures map SPEC 5.9 reasons', () => {
  it('noKey marks the first step before any work', async () => {
    const saved = process.env.OPENAI_API_KEY;
    delete process.env.OPENAI_API_KEY;
    try {
      const { row, run } = source(base);
      const never: ModelClient = {
        requiresKey: true,
        classify: async () => { throw new Error('should not call'); },
        distill: async () => { throw new Error('should not call'); },
        followup: async () => { throw new Error('should not call'); },
        lesson: async () => { throw new Error('should not call'); },
      };
      await executePipeline(row.id, run.id, base, { db, client: never });
      const { run: finished, last } = failureOf(run.id);
      expect(getSource(row.id, db)?.failReason).toBe('noKey');
      expect(last).toMatchObject({ step: 'extract', status: 'err' });
      expect(finished.status).toBe('failed');
    } finally {
      if (saved !== undefined) process.env.OPENAI_API_KEY = saved;
    }
  });

  it('login and unreachable come from the fetch step', async () => {
    for (const [status, reason] of [[403, 'login'], [500, 'unreachable']] as const) {
      const { row, run } = source({ ...base, mode: 'link', url: 'https://example.dev/a' });
      const fetchImpl = async () => new Response('x', { status });
      await executePipeline(row.id, run.id, { ...base, mode: 'link', url: 'https://example.dev/a' }, {
        db, fetchImpl, client: new FakeModelClient({ fixtureDir: 'test/fixtures/model' }),
      });
      expect(getSource(row.id, db)?.failReason).toBe(reason);
      expect(failureOf(run.id).last).toMatchObject({ step: 'fetch', status: 'err' });
    }
  });

  it('too-large comes from the PDF read limit', async () => {
    const input: PipelineInput = { ...base, mode: 'pdf', fileName: 'big.pdf', text: undefined };
    const { row, run } = source(input);
    await executePipeline(row.id, run.id, input, {
      db,
      readPdf: async () => ({ data: new Uint8Array(8), pages: 301 }),
      extractPdf: async () => { throw new Error('should not extract'); },
      client: new FakeModelClient({ fixtureDir: 'test/fixtures/model' }),
    });
    expect(getSource(row.id, db)?.failReason).toBe('tooLarge');
    expect(failureOf(run.id).last).toMatchObject({ step: 'read', status: 'err' });
  });

  it('scanned comes from the PDF extract step', async () => {
    const input: PipelineInput = { ...base, mode: 'pdf', fileName: 'scan.pdf', text: undefined };
    const { row, run } = source(input);
    await executePipeline(row.id, run.id, input, {
      db,
      readPdf: async () => ({ data: new Uint8Array(8), pages: 1 }),
      extractPdf: async () => { throw new IngestError(scannedFailure()); },
      client: new FakeModelClient({ fixtureDir: 'test/fixtures/model' }),
    });
    expect(getSource(row.id, db)?.failReason).toBe('scanned');
    expect(failureOf(run.id).last).toMatchObject({ step: 'extract', status: 'err' });
  });

  it('thin comes from web extraction', async () => {
    const input: PipelineInput = { ...base, mode: 'link', url: 'https://example.dev/shell', text: undefined };
    const { row, run } = source(input);
    const fetchImpl = async () => new Response(
      '<html><head><title>shell</title></head><body><div id="app"></div><script>render()</script></body></html>',
      { status: 200 },
    );
    await executePipeline(row.id, run.id, input, {
      db, fetchImpl, client: new FakeModelClient({ fixtureDir: 'test/fixtures/model' }),
    });
    expect(getSource(row.id, db)?.failReason).toBe('thin');
    expect(failureOf(run.id).last).toMatchObject({ step: 'extract', status: 'err' });
  });

  it('api comes from a model failure', async () => {
    const { row, run } = source(base);
    await executePipeline(row.id, run.id, base, {
      db, client: new FakeModelClient({ fixtureDir: 'test/fixtures/model', failOn: 'classify', failCode: 'overloaded_error' }),
    });
    expect(getSource(row.id, db)?.failReason).toBe('api');
    expect(failureOf(run.id).last).toMatchObject({ step: 'classify', status: 'err' });
  });

  it('empty comes from zero cards and keeps no drafts', async () => {
    const { row, run } = source(base);
    await executePipeline(row.id, run.id, base, {
      db, client: new FakeModelClient({ fixtureDir: 'test/fixtures/model', distillFixture: 'distill-empty', classifyFixture: 'classify-article' }),
    });
    expect(getSource(row.id, db)?.failReason).toBe('empty');
    expect(failureOf(run.id).last).toMatchObject({ step: 'distill', status: 'err' });
    expect(db.select().from(cards).all()).toHaveLength(0);
  });

  it('unexpected comes from another error', async () => {
    const { row, run } = source(base);
    const broken: ModelClient = {
      requiresKey: false,
      classify: async () => { throw new Error('boom'); },
      distill: async () => { throw new Error('boom'); },
      followup: async () => { throw new Error('boom'); },
      lesson: async () => { throw new Error('boom'); },
    };
    await executePipeline(row.id, run.id, base, { db, client: broken });
    expect(getSource(row.id, db)?.failReason).toBe('unexpected');
    expect(failureOf(run.id).last).toMatchObject({ step: 'classify', status: 'err' });
  });
});

describe('pipeline re-extraction lesson links', () => {
  it('links adopted cards to the new lesson sections and sends unlocatable quotes to the last section', async () => {
    const { row } = source(base);
    const client = () => new FakeModelClient({
      fixtureDir: 'test/fixtures/model', classifyFixture: 'classify-article', distillFixture: 'distill-article',
    });
    await executePipeline(row.id, startRun(row.id, db).id, base, { db, client: client() });
    const pending = db.select().from(cards).where(and(eq(cards.sourceId, row.id), eq(cards.status, 'pending'))).all();
    const target = pending.find((card) => card.quoteVerified)!;
    db.update(cards).set({ status: 'adopted', adoptedAt: new Date().toISOString() }).where(eq(cards.id, target.id)).run();
    const lost = insertDrafts(row.id, [{
      q: 'lost old card', one: 'one', pts: ['p'], deep: 'deep', followups: [], difficulty: 1, kind: 'fact',
      quote: 'this quote is not in the source', quoteVerified: false,
      where: { kind: 'section', n: 1, title: 'old' }, lessonSectionId: null,
    }], db)[0]!;
    db.update(cards).set({ status: 'adopted', adoptedAt: new Date().toISOString() }).where(eq(cards.id, lost.id)).run();
    const before = db.select().from(cards).where(eq(cards.id, target.id)).get()!;

    await executePipeline(row.id, startRun(row.id, db).id, base, { db, client: client() });

    const after = db.select().from(cards).where(eq(cards.id, target.id)).get()!;
    const lesson = getLesson(row.id, db)!;
    const sectionIds = new Set(lesson.sections.map((section) => section.id));
    expect(after.lessonSectionId).not.toBeNull();
    expect(sectionIds.has(after.lessonSectionId!)).toBe(true);
    expect(db.select().from(cards).where(eq(cards.id, lost.id)).get()!.lessonSectionId)
      .toBe(lesson.sections.at(-1)!.id);
    expect(after).toMatchObject({
      status: before.status, q: before.q, one: before.one, quote: before.quote, idx: before.idx, adoptedAt: before.adoptedAt,
    });
  });
});
