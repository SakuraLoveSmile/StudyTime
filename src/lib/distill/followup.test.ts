// @vitest-environment node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { and, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeDatabase, getDb, openDatabase, type Db } from '@/lib/db/client';
import { cards } from '@/lib/db/schema';
import {
  createSource,
  getFollowupCard,
  getLatestRun,
  getSource,
  insertDrafts,
  saveSourceText,
  softDeleteCard,
  setLesson,
  sourceCounts,
  updateSource,
} from '@/lib/db/repo';
import { getImportView } from '@/lib/view/live-import';
import { getLessonView } from '@/lib/view/live';
import { followupKey } from '@/lib/followup/key';
import { extractPdfFile } from '@/lib/ingest/extract-pdf';
import type { ModelClient } from './client';
import { FakeModelClient } from './client';
import { executeFollowup } from './followup';
import { adoptDrafts, saveDraft } from '@/app/actions/drafts';

const question = 'AOF 重写是怎么实现的？';
const text = 'Redis 的持久化有 RDB 和 AOF。开启混合持久化后，AOF 重写时会先把当前数据以 RDB 格式写入文件开头，之后的增量命令再以 AOF 格式追加。';
let dir: string;
let file: string;
let db: Db;
let previousDb: string | undefined;
let previousDelay: string | undefined;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shixi-followup-'));
  file = path.join(dir, 'test.db');
  db = openDatabase(file);
  previousDb = process.env.SHIXI_DB;
  previousDelay = process.env.SHIXI_FAKE_MODEL_DELAY_MS;
  process.env.SHIXI_DB = file;
});

afterEach(() => {
  try { closeDatabase(getDb()); } catch { /* not opened */ }
  try { db.$client.close(); } catch { /* closed */ }
  if (previousDb === undefined) delete process.env.SHIXI_DB;
  else process.env.SHIXI_DB = previousDb;
  if (previousDelay === undefined) delete process.env.SHIXI_FAKE_MODEL_DELAY_MS;
  else process.env.SHIXI_FAKE_MODEL_DELAY_MS = previousDelay;
  fs.rmSync(dir, { recursive: true, force: true });
});

function seed() {
  const source = createSource({
    kind: 'web', title: 'Redis 持久化', url: 'https://example.dev/aof', status: 'ready',
  }, db);
  saveSourceText(source.id, text, [{ title: '持久化', start: 0, end: text.length }], db);
  const sections = setLesson(source.id, ['一', '二', '三'], [{ title: '持久化' }], db);
  const [parent] = insertDrafts(source.id, [{
    q: 'RDB 和 AOF 怎么选？', one: '生产常用混合持久化。', pts: ['RDB 快照', 'AOF 日志', '混合'], deep: '按恢复目标选择。',
    followups: [question, '另一个追问'], difficulty: 2, kind: 'qa',
    quote: '开启混合持久化后，AOF 重写时会先把当前数据以 RDB 格式写入文件开头',
    quoteVerified: true, where: { kind: 'section', n: 1, title: '持久化' }, lessonSectionId: sections[0]!.id,
  }], db);
  db.update(cards).set({ status: 'adopted', adoptedAt: new Date().toISOString() }).where(eq(cards.id, parent!.id)).run();
  return { sourceId: source.id, parentId: parent!.id, sectionId: sections[0]!.id };
}

function fake() {
  return new FakeModelClient({ fixtureDir: 'test/fixtures/model' });
}

describe('P1-02 follow-up generation', () => {
  it('writes one pending card, a two-line run, review status and the marker; duplicate clicks do not call the model', async () => {
    const { sourceId, parentId, sectionId } = seed();
    const client = fake();
    const spy = vi.spyOn(client, 'followup');
    const first = await executeFollowup(sourceId, parentId, question, { db, client });
    expect(first).toEqual({ state: 'added' });
    expect(spy).toHaveBeenCalledTimes(1);

    const pending = db.select().from(cards).where(and(eq(cards.sourceId, sourceId), eq(cards.status, 'pending'))).all();
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({
      q: question,
      followupKey: followupKey(parentId, question),
      lessonSectionId: sectionId,
      idx: 2,
      whereKind: 'section',
      whereN: 1,
      whereTitle: '持久化',
      quoteVerified: true,
    });
    expect(pending[0]!.one).toContain('RDB');
    expect(getSource(sourceId, db)?.status).toBe('review');
    expect(sourceCounts(sourceId, db)).toEqual({ cards: 2, pending: 1 });

    const run = getLatestRun(sourceId, db)!;
    expect(run.status).toBe('done');
    expect(run.log.map((line) => [line.step, line.status])).toEqual([
      ['followup', 'ok'],
      ['verify', 'ok'],
    ]);
    expect(run.log[0]!.detail).toBe('1 张（追问）');
    expect(run.log[1]!.detail).toBe('1/1 通过');
    expect(run.costUsd).toBeGreaterThan(0);

    const view = getImportView(sourceId, db);
    expect(view.phase).toBe('review');
    expect(view.drafts?.rows[0]).toMatchObject({ q: question, verified: true, followup: true });
    expect(view.log).toHaveLength(2);

    const lesson = getLessonView(sourceId, 'read', db)!;
    const parent = lesson.sections.flatMap((section) => section.cards).find((card) => card.id === parentId)!;
    expect(parent.followupStates?.[0]).toEqual({ state: 'added' });
    expect(getLessonView(sourceId, 'read', db)!.sections.flatMap((section) => section.cards)).toHaveLength(2);

    const second = await executeFollowup(sourceId, parentId, question, { db, client });
    expect(second).toEqual({ state: 'added' });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(db.select().from(cards).where(and(eq(cards.sourceId, sourceId), eq(cards.status, 'pending'))).all()).toHaveLength(1);
  });

  it('editing keeps the followup key/marker; adoption returns the source to ready and the chip to generated', async () => {
    const { sourceId, parentId } = seed();
    const client = fake();
    await executeFollowup(sourceId, parentId, question, { db, client });
    const pending = db.select().from(cards).where(and(eq(cards.sourceId, sourceId), eq(cards.status, 'pending'))).get()!;
    const key = pending.followupKey;
    const updated = await saveDraft(sourceId, pending.id, {
      q: '改过的追问？', one: '改过的答案。', ptsText: '甲\n乙', deep: '改过', quote: pending.quote,
    });
    expect(updated.followup).toBe(true);
    const stored = db.select().from(cards).where(eq(cards.id, pending.id)).get()!;
    expect(stored.followupKey).toBe(key);
    expect(stored.q).toBe('改过的追问？');
    expect(getImportView(sourceId, db).drafts?.rows[0].followup).toBe(true);

    await adoptDrafts(sourceId, [pending.id], [pending.id]);
    expect(getSource(sourceId, db)?.status).toBe('ready');
    expect(sourceCounts(sourceId, db)).toEqual({ cards: 2, pending: 0 });
    const lesson = getLessonView(sourceId, 'read', db)!;
    const parent = lesson.sections.flatMap((section) => section.cards).find((card) => card.id === parentId)!;
    expect(parent.followupStates?.[0]).toEqual({ state: 'generated' });
  });

  it('returns generated for an adopted duplicate and allows regeneration after discard', async () => {
    const { sourceId, parentId } = seed();
    const client = fake();
    const spy = vi.spyOn(client, 'followup');
    await executeFollowup(sourceId, parentId, question, { db, client });
    const first = db.select().from(cards).where(and(eq(cards.sourceId, sourceId), eq(cards.status, 'pending'))).get()!;
    db.update(cards).set({ status: 'adopted' }).where(eq(cards.id, first.id)).run();
    updateSource(sourceId, { status: 'ready' }, db);
    expect(await executeFollowup(sourceId, parentId, question, { db, client })).toEqual({ state: 'generated' });
    expect(spy).toHaveBeenCalledTimes(1);

    db.update(cards).set({ status: 'discarded' }).where(eq(cards.id, first.id)).run();
    updateSource(sourceId, { status: 'ready' }, db);
    expect(await executeFollowup(sourceId, parentId, question, { db, client })).toEqual({ state: 'added' });
    expect(spy).toHaveBeenCalledTimes(2);
    expect(getFollowupCard(sourceId, followupKey(parentId, question), db)?.status).toBe('pending');
  });

  it('maps network/api/unexpected/noKey failures without a draft or source change', async () => {
    for (const [code, reason] of [['APIConnectionError', 'network'], ['500', 'api']] as const) {
      const { sourceId, parentId } = seed();
      const client = new FakeModelClient({ fixtureDir: 'test/fixtures/model', failOn: 'followup', failCode: code });
      expect(await executeFollowup(sourceId, parentId, question, { db, client })).toEqual({ state: 'failed', reason });
      expect(sourceCounts(sourceId, db)).toEqual({ cards: 1, pending: 0 });
      expect(getSource(sourceId, db)?.status).toBe('ready');
      const run = getLatestRun(sourceId, db)!;
      expect(run.status).toBe('failed');
      expect(run.log[0]?.step).toBe('followup');
      expect(run.log[0]?.status).toBe('err');
    }
    const { sourceId, parentId } = seed();
    const broken: ModelClient = {
      requiresKey: false,
      classify: async () => { throw new Error('unused'); },
      distill: async () => { throw new Error('unused'); },
      followup: async () => { throw new Error('boom'); },
      lesson: async () => { throw new Error('unused'); },
    };
    expect(await executeFollowup(sourceId, parentId, question, { db, client: broken })).toEqual({ state: 'failed', reason: 'unexpected' });

    const saved = process.env.OPENAI_API_KEY;
    delete process.env.OPENAI_API_KEY;
    try {
      const keyless: ModelClient = {
        requiresKey: true,
        classify: async () => { throw new Error('unused'); },
        distill: async () => { throw new Error('unused'); },
        followup: async () => { throw new Error('unused'); },
        lesson: async () => { throw new Error('unused'); },
      };
      const second = seed();
      expect(await executeFollowup(second.sourceId, second.parentId, question, { db, client: keyless })).toEqual({ state: 'failed', reason: 'noKey' });
      expect(getLatestRun(second.sourceId, db)?.status).toBe('failed');
      expect(getLatestRun(second.sourceId, db)?.log[0]?.detail).toContain('OPENAI_API_KEY');
    } finally {
      if (saved === undefined) delete process.env.OPENAI_API_KEY;
      else process.env.OPENAI_API_KEY = saved;
    }
  });

  it('keeps one draft under concurrent same-key requests', async () => {
    const { sourceId, parentId } = seed();
    process.env.SHIXI_FAKE_MODEL_DELAY_MS = '40';
    const client = fake();
    const spy = vi.spyOn(client, 'followup');
    const results = await Promise.all([
      executeFollowup(sourceId, parentId, question, { db, client }),
      executeFollowup(sourceId, parentId, question, { db, client }),
    ]);
    expect(results).toEqual([{ state: 'added' }, { state: 'added' }]);
    expect(spy).toHaveBeenCalledTimes(2);
    expect(db.select().from(cards).where(and(eq(cards.sourceId, sourceId), eq(cards.status, 'pending'))).all()).toHaveLength(1);
    expect(sourceCounts(sourceId, db)).toEqual({ cards: 2, pending: 1 });
  });
});


it('records the page where the PDF quote actually appears, not the section first page', async () => {
  const fixtureDir = path.join(process.cwd(), 'test/fixtures/model');
  const pdfPath = path.join(process.cwd(), 'test/fixtures/ingest/text.pdf');
  const pdf = await extractPdfFile(pdfPath);
  const sample = JSON.parse(fs.readFileSync(path.join(fixtureDir, 'followup.json'), 'utf8')) as { card: Record<string, unknown> };
  const pageTwoStart = pdf.pageStarts![1]!;
  const quote = pdf.text.slice(pageTwoStart, pageTwoStart + 40);
  expect(pageTwoStart).toBeGreaterThan(0);
  const client = new FakeModelClient({ fixtureDir });
  vi.spyOn(client, 'followup').mockResolvedValue({
    data: { card: { ...sample.card, quote } as never },
    usage: { inputTokens: 10, outputTokens: 10, cacheCreationInputTokens: 0, cacheReadInputTokens: 0 },
  });
  const sourceId = 'pdf-source';
  const spy = vi.spyOn(process, 'cwd').mockReturnValue(dir);
  try {
    fs.mkdirSync(path.join(dir, 'data', 'files'), { recursive: true });
    fs.copyFileSync(pdfPath, path.join(dir, 'data', 'files', `${sourceId}.pdf`));
    createSource({ id: sourceId, kind: 'pdf', title: 'text.pdf', fileName: `${sourceId}.pdf`, status: 'ready', pages: 2 }, db);
    saveSourceText(sourceId, pdf.text, pdf.sections, db);
    const sections = setLesson(sourceId, ['一', '二', '三'], [{ title: pdf.sections[0]!.title }], db);
    const [parent] = insertDrafts(sourceId, [{
      q: '这一章在讲什么？', one: '缓存失效的三种情形。', pts: ['穿透', '击穿', '雪崩'], deep: '先回忆区别，再回忆对策。',
      followups: [question], difficulty: 2, kind: 'qa', quote: pdf.text.slice(0, 30), quoteVerified: true,
      where: { kind: 'page', page: 1 }, lessonSectionId: sections[0]!.id,
    }], db);
    db.update(cards).set({ status: 'adopted', adoptedAt: new Date().toISOString() }).where(eq(cards.id, parent!.id)).run();
    const result = await executeFollowup(sourceId, parent!.id, question, { db, client });
    expect(result).toEqual({ state: 'added' });
    const pending = db.select().from(cards).where(and(eq(cards.sourceId, sourceId), eq(cards.status, 'pending'))).get()!;
    expect(pending.quoteVerified).toBe(true);
    expect(pending.whereKind).toBe('page');
    expect(pending.wherePage).toBe(2);
  } finally {
    spy.mockRestore();
  }
});


it('a soft-deleted follow-up card releases the parent chip and the unique key', async () => {
  const { sourceId, parentId } = seed();
  const client = fake();
  await executeFollowup(sourceId, parentId, question, { db, client });
  const first = db.select().from(cards).where(and(eq(cards.sourceId, sourceId), eq(cards.status, 'pending'))).get()!;
  await adoptDrafts(sourceId, [first.id], [first.id]);
  expect(getLessonView(sourceId, 'read', db)!.sections.flatMap((section) => section.cards)
    .find((card) => card.id === parentId)!.followupStates?.[0]).toEqual({ state: 'generated' });

  expect(softDeleteCard(sourceId, first.id, db)?.deletedAt).toBeTruthy();
  expect(getFollowupCard(sourceId, followupKey(parentId, question), db)).toBeNull();
  expect(getLessonView(sourceId, 'read', db)!.sections.flatMap((section) => section.cards)
    .find((card) => card.id === parentId)!.followupStates?.[0]).toEqual({ state: 'idle' });

  updateSource(sourceId, { status: 'ready' }, db);
  expect(await executeFollowup(sourceId, parentId, question, { db, client })).toEqual({ state: 'added' });
  expect(getFollowupCard(sourceId, followupKey(parentId, question), db)?.status).toBe('pending');
});
