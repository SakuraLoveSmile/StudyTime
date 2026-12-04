// @vitest-environment node
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { closeDatabase, openDatabase, type Db } from './client';
import {
  appendRunLog,
  createSource,
  discardPendingDrafts,
  finishRun,
  getLatestRun,
  getLesson,
  getOrCreateDeck,
  getSource,
  getSourceText,
  insertDrafts,
  listDecks,
  listSources,
  markInterruptedRuns,
  nameKey,
  saveSourceText,
  setLesson,
  sourceCounts,
  startRun,
  updateSource,
  type NewDraft,
} from './repo';

let dir = '';
let db: Db;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'shixi-repo-'));
  db = openDatabase(join(dir, 'test.db'));
});

afterEach(() => {
  closeDatabase(db);
  rmSync(dir, { recursive: true, force: true });
});

function draft(index: number): NewDraft {
  return {
    q: `问题 ${index}`,
    one: `一句话 ${index}`,
    pts: [`要点 ${index}`],
    deep: `深挖 ${index}`,
    followups: [`追问 ${index}`],
    difficulty: 2,
    kind: 'qa',
    quote: '引用',
    quoteVerified: true,
    where: { kind: 'section', n: 1, title: '基础' },
  };
}

function source(title = '示例来源') {
  return createSource({ kind: 'web', title, url: 'https://example.dev/a' }, db);
}

it('name_key trims and lowercases the deck name', () => {
  expect(nameKey(' redis ')).toBe('redis');
  expect(nameKey('Java 并发')).toBe('java 并发');
});

it('repo reuses a deck created with a different case and padding', () => {
  const first = getOrCreateDeck('Redis', db);
  const again = getOrCreateDeck(' redis ', db);
  expect(again.id).toBe(first.id);
  expect(listDecks(db).map((deck) => deck.name)).toEqual(['Redis']);
});

it('repo creates, reads and updates a source', () => {
  const created = source('Redis 高频面试题');
  expect(getSource(created.id, db)?.title).toBe('Redis 高频面试题');
  const updated = updateSource(created.id, { status: 'failed', failReason: 'thin', progress: 10, pages: 68 }, db);
  expect(updated.status).toBe('failed');
  expect(updated.failReason).toBe('thin');
  expect(updated.pages).toBe(68);
  expect(getSource('missing', db)).toBeNull();
});

it('repo saves extracted text and sections, replacing the previous ones', () => {
  const row = source();
  saveSourceText(row.id, '一二三 四五六', [{ title: '第一节', start: 0, end: 6 }], db);
  expect(getSourceText(row.id, db)).toEqual({ text: '一二三 四五六', chars: 6 });
  saveSourceText(row.id, '甲乙', [{ title: '整篇', start: 0, end: 2 }], db);
  expect(getSourceText(row.id, db)).toEqual({ text: '甲乙', chars: 2 });
});

it('repo starts a run, appends log lines and finishes it', () => {
  const row = source();
  const run = startRun(row.id, db);
  appendRunLog(run.id, { step: 'fetch', status: 'run', detail: '' }, db);
  appendRunLog(run.id, { step: 'fetch', status: 'ok', detail: '示例 · 12.3 KB', seconds: 1.4 }, db);
  const latest = getLatestRun(row.id, db);
  expect(latest?.log.map((line) => line.status)).toEqual(['run', 'ok']);
  const finished = finishRun(run.id, { status: 'done', seconds: 46.8, costUsd: 0.31, log: latest!.log }, db);
  expect(finished.status).toBe('done');
  expect(finished.seconds).toBe(46.8);
  expect(finished.finishedAt).not.toBeNull();
});

it('5.18 counts pending drafts as cards and drops discarded ones', () => {
  const row = source();
  const drafts = insertDrafts(row.id, [draft(1), draft(2), draft(3)], db);
  expect(sourceCounts(row.id, db)).toEqual({ cards: 3, pending: 3 });
  db.$client.prepare('update cards set status = ?, adopted_at = ? where id = ?').run('adopted', new Date().toISOString(), drafts[0]!.id);
  expect(sourceCounts(row.id, db)).toEqual({ cards: 3, pending: 2 });
  expect(discardPendingDrafts(row.id, db)).toBe(2);
  expect(sourceCounts(row.id, db)).toEqual({ cards: 1, pending: 0 });
});

it('repo stores the lesson summary and sections in order', () => {
  const row = source();
  const sections = setLesson(row.id, ['一', '二', '三'], [{ title: '基础' }, { title: '持久化' }], db);
  expect(sections.map((section) => section.idx)).toEqual([1, 2]);
  expect(getLesson(row.id, db)).toEqual({
    summary: ['一', '二', '三'],
    sections: [
      { id: sections[0]!.id, sourceId: row.id, idx: 1, title: '基础' },
      { id: sections[1]!.id, sourceId: row.id, idx: 2, title: '持久化' },
    ],
  });
  expect(getLesson(source().id, db)).toBeNull();
});

it('repo lists sources newest first with their counts', () => {
  const older = createSource({ kind: 'web', title: '旧', createdAt: '2026-11-01T00:00:00.000Z' }, db);
  const newer = createSource({ kind: 'pdf', title: '新', createdAt: '2026-12-03T00:00:00.000Z' }, db);
  insertDrafts(newer.id, [draft(1), draft(2)], db);
  const listed = listSources(db);
  expect(listed.map((row) => row.title)).toEqual(['新', '旧']);
  expect(listed[0]).toMatchObject({ cards: 2, pending: 2 });
  expect(listed[1]!.id).toBe(older.id);
  expect(listed[1]).toMatchObject({ cards: 0, pending: 0 });
});

it('repo marks interrupted runs as failed on startup', () => {
  const running = source('跑着的');
  const run = startRun(running.id, db);
  updateSource(running.id, { status: 'running', progress: 60 }, db);
  const done = source('完成的');
  updateSource(done.id, { status: 'ready' }, db);
  expect(markInterruptedRuns(db)).toBe(1);
  expect(getSource(running.id, db)).toMatchObject({ status: 'failed', failReason: 'unexpected' });
  expect(getLatestRun(running.id, db)).toMatchObject({ id: run.id, status: 'failed' });
  expect(getSource(done.id, db)?.status).toBe('ready');
});