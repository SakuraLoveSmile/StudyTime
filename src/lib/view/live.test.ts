// @vitest-environment node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type Db } from '@/lib/db/client';
import { cards, sources } from '@/lib/db/schema';
import { seedEmptyDatabase } from '../../../scripts/seed';
import {
  getDue,
  getLessonView,
  getLibraryView,
  getReviewQueue,
  getShellView,
  getTodayView,
} from './live';

const now = new Date(2026, 11, 5, 9);
let dir: string;
let db: Db;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shixi-live-'));
  db = openDatabase(path.join(dir, 'demo.db'));
  seedEmptyDatabase(db, now);
});

afterEach(() => {
  db.$client.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('live view adapters', () => {
  it('matches the fixture today numbers: due 23 = 18 reviews + 5 new', () => {
    const view = getTodayView(now, db);
    expect(view).toMatchObject({
      hasSources: true,
      due: 23,
      reviewDue: 18,
      newToday: 5,
      dueTomorrow: 18,
      streak: 12,
    });
    expect(view.heat).toHaveLength(112);
    expect(view.forecast).toEqual([23, 18, 8, 8, 6, 6, 5]);
    expect(view.decks.map((deck) => deck.name)).toEqual(['Redis', '计算机网络', 'Java 并发', 'React']);
    expect(view.decks.map((deck) => deck.cards)).toEqual([18, 24, 22, 16]);
    expect(view.decks.map((deck) => deck.mastery)).toEqual([67, 83, 41, 25]);
    expect(view.recent).toHaveLength(3);
    expect(view.recent[0]).toMatchObject({ cards: 18, pending: 0 });
    expect(getDue(now, db)).toBe(23);
    expect(getShellView('review', now, db)).toEqual({ screen: 'review', due: 23 });
  });

  it('groups the library only by decks with sources, newest source first', () => {
    const view = getLibraryView(db);
    expect(view.sourceCount).toBe(7);
    expect(view.groups.map((group) => group.deck.name)).toEqual(['Redis', '计算机网络', 'Java 并发', 'React']);
    expect(view.groups.map((group) => group.sources.length)).toEqual([1, 3, 2, 1]);
    const network = view.groups[1]!;
    expect(network.sources.map((source) => source.title)).toEqual([
      'TCP 连接管理图解',
      'HTTP 缓存机制详解',
      '计算机网络速记',
    ]);
    expect(network.deck).toMatchObject({ cards: 24, mastery: 83 });
  });

  it('renders the Redis lesson with all three sections, cards and mastery levels', () => {
    const source = db.select().from(sources).where(eq(sources.title, 'Redis 高频面试题 30 问')).get();
    expect(source).toBeTruthy();
    const lesson = getLessonView(source!.id, 'read', db);
    expect(lesson).toMatchObject({
      title: 'Redis 高频面试题 30 问',
      deck: 'Redis',
      kind: 'web',
      material: 'qa',
      importedOn: '2026-12-04',
      view: 'read',
    });
    expect(lesson!.summary).toHaveLength(3);
    expect(lesson!.sections.map((section) => section.title)).toEqual(['基础', '持久化', '缓存治理']);
    expect(lesson!.sections.reduce((sum, section) => sum + section.cards.length, 0)).toBe(18);
    expect(lesson!.mastery).toEqual({ mastered: 12, learning: 4, new: 2, total: 18 });
    expect(lesson!.sections[0]!.cards[0]).toMatchObject({ difficulty: expect.any(Number), level: 2 });
    expect(getLessonView('missing', 'read', db)).toBeNull();
  });

  it('renders PDF lessons with page quotes and the stored file name as origin', () => {
    const source = db.select().from(sources).where(eq(sources.kind, 'pdf')).get();
    expect(source).toBeTruthy();
    const lesson = getLessonView(source!.id, 'cheat', db);
    expect(lesson).toMatchObject({ kind: 'pdf', view: 'cheat', origin: source!.fileName });
    const card = lesson!.sections.flatMap((section) => section.cards)[0]!;
    expect(card.where.kind).toBe('page');
  });

  it('builds a 23-card queue and exposes SRS fields for the browser preview', () => {
    const view = getReviewQueue(now, db);
    expect(view.queue).toHaveLength(23);
    expect(view.nextDue).toBe(18);
    expect(Object.keys(view.srs)).toHaveLength(23);
    expect(view.queue[0]).toMatchObject({ deck: 'Redis', sourceTitle: 'Redis 高频面试题 30 问' });
    expect(view.queue[0]!.section).toBeTruthy();
    const first = view.srs[view.queue[0]!.id]!;
    expect(first.createdAt).toBeTruthy();
    for (const cardView of view.queue) expect(view.srs[cardView.id]).toBeTruthy();
  });

  it('keeps adopted cards out of a rated queue after their due moves forward', () => {
    const queued = getReviewQueue(now, db).queue[0]!;
    db.update(cards).set({ due: new Date(2026, 11, 20, 9).toISOString() }).where(eq(cards.id, queued.id)).run();
    expect(getReviewQueue(now, db).queue.map((card) => card.id)).not.toContain(queued.id);
  });
});
