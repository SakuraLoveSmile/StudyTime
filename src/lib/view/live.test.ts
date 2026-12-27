// @vitest-environment node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { t } from '@/copy/zh-CN';
import { openDatabase, type Db } from '@/lib/db/client';
import { cards, reviews, sources } from '@/lib/db/schema';
import { seedEmptyDatabase } from '../../../scripts/seed';
import { deleteSource, moveSource, setCardPaused, softDeleteCard, updateSettings } from '@/lib/db/repo';
import {
  getDue,
  getLessonView,
  getLibraryView,
  getReviewQueue,
  getSettingsView,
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

  it('renders PDF lessons with page quotes and the uploaded file name as origin', () => {
    const source = db.select().from(sources).where(eq(sources.kind, 'pdf')).get();
    expect(source).toBeTruthy();
    const lesson = getLessonView(source!.id, 'cheat', db);
    expect(lesson).toMatchObject({ kind: 'pdf', view: 'cheat', origin: '深入理解 JVM 第 3 章.pdf' });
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

  it('P1-04 injects dailyNewLimit into today counts, due and review queue', () => {
    expect(getTodayView(now, db)).toMatchObject({ due: 23, newToday: 5 });
    const sourceId = db.select().from(sources).all()[0]!.id;
    const nowIso = now.toISOString();
    db.insert(cards).values(Array.from({ length: 25 }, (_, i) => ({
      id: `extra-new-${i}`,
      sourceId,
      idx: 100 + i,
      q: `q${i}`,
      one: `a${i}`,
      pts: [],
      deep: '',
      followups: [],
      difficulty: 1,
      kind: 'qa' as const,
      quote: `q${i}`,
      quoteVerified: true,
      whereKind: 'section' as const,
      whereN: 1,
      whereTitle: '基础',
      status: 'adopted' as const,
      createdAt: nowIso,
      due: nowIso,
      stability: 0,
      scheduledDays: 0,
      learningSteps: 0,
      reps: 0,
      state: 0,
    }))).run();
    expect(getTodayView(now, db)).toMatchObject({ due: 38, newToday: 20, forecast: [38, 18, 8, 8, 6, 6, 5] });
    updateSettings({ dailyNewLimit: 30 }, db);
    expect(getTodayView(now, db)).toMatchObject({ due: 48, newToday: 30, forecast: [48, 18, 8, 8, 6, 6, 5] });
    expect(getDue(now, db)).toBe(48);
    expect(getReviewQueue(now, db).queue).toHaveLength(48);
    updateSettings({ dailyNewLimit: 5 }, db);
    expect(getTodayView(now, db)).toMatchObject({ due: 23, newToday: 5 });
  });

  it('P1-04 getSettingsView exposes production defaults, today counts and model env fallback', () => {
    const savedModel = process.env.SHIXI_MODEL;
    try {
      delete process.env.SHIXI_MODEL;
      let view = getSettingsView(now, db);
      expect(view).toMatchObject({
        theme: 'system',
        fontScale: 1,
        dailyNewLimit: 20,
        dailyNewDraft: '20',
        dailyNewError: '',
        maxIntervalDays: 365,
        modelId: 'group/token-plan',
        modelDraft: 'group/token-plan',
        modelFetch: 'idle',
        modelHintKind: 'idle',
        modelHintError: '',
        status: '',
        statusText: t('settings.status.idle'),
        feedbackText: '',
        today: { due: 23, reviewDue: 18, learnedNewToday: 0, eligibleNew: 5 },
      });
      expect(view.modelOptions).toEqual(['group/token-plan', 'auto/qwen4-max']);
      expect(view.presets).toEqual(['group/token-plan', 'auto/qwen4-max']);

      process.env.SHIXI_MODEL = 'auto/qwen4-max';
      view = getSettingsView(now, db);
      expect(view.modelId).toBe('auto/qwen4-max');
      expect(view.modelDraft).toBe('auto/qwen4-max');

      updateSettings({
        theme: 'dark', fontScale: 1.25, dailyNewLimit: 30, maxIntervalDays: 120, modelId: 'custom/model',
      }, db);
      view = getSettingsView(now, db);
      expect(view).toMatchObject({
        theme: 'dark',
        fontScale: 1.25,
        dailyNewLimit: 30,
        dailyNewDraft: '30',
        maxIntervalDays: 120,
        modelId: 'custom/model',
        modelDraft: 'custom/model',
        today: { due: 23, reviewDue: 18, learnedNewToday: 0, eligibleNew: 5 },
      });
    } finally {
      if (savedModel === undefined) delete process.env.SHIXI_MODEL;
      else process.env.SHIXI_MODEL = savedModel;
    }
  });

  it('P1-04 changing maxIntervalDays never rewrites historical card schedule fields', () => {
    const before = db.select().from(cards).all()
      .map(({ id, due, scheduledDays, learningSteps }) => ({ id, due, scheduledDays, learningSteps }));
    updateSettings({ maxIntervalDays: 120 }, db);
    const after = db.select().from(cards).all()
      .map(({ id, due, scheduledDays, learningSteps }) => ({ id, due, scheduledDays, learningSteps }));
    expect(after).toEqual(before);
  });
});


it('pauses a card out of due/forecast/queue while keeping lesson, source and mastery counts', () => {
  const before = getTodayView(now, db);
  const queued = getReviewQueue(now, db).queue[0]!;
  const sourceId = queued.sourceId;
  const lessonBefore = getLessonView(sourceId, 'read', db)!;
  const sourceBefore = getLibraryView(db).groups.flatMap((group) => group.sources).find((source) => source.id === sourceId)!;
  const cardBefore = db.select().from(cards).where(eq(cards.id, queued.id)).get()!;

  expect(setCardPaused(queued.id, true, db)?.pausedAt).toBeTruthy();
  const after = getTodayView(now, db);
  expect(after.due).toBe(before.due - 1);
  expect(after.forecast[0]).toBe(before.forecast[0] - 1);
  expect(getReviewQueue(now, db).queue.map((card) => card.id)).not.toContain(queued.id);
  const lessonAfter = getLessonView(sourceId, 'read', db)!;
  expect(lessonAfter.sections.flatMap((section) => section.cards).find((card) => card.id === queued.id)?.paused).toBe(true);
  expect(lessonAfter.mastery).toEqual(lessonBefore.mastery);
  const sourceAfter = getLibraryView(db).groups.flatMap((group) => group.sources).find((source) => source.id === sourceId)!;
  expect(sourceAfter.cards).toBe(sourceBefore.cards);

  setCardPaused(queued.id, false, db);
  expect(getTodayView(now, db).due).toBe(before.due);
  expect(cardBefore.id).toBe(queued.id);
});

it('soft-deletes a card from lesson, counts and queue while keeping the review rows', () => {
  const source = db.select().from(sources).where(eq(sources.title, 'Redis 高频面试题 30 问')).get()!;
  const lessonBefore = getLessonView(source.id, 'read', db)!;
  const target = lessonBefore.sections[0]!.cards[0]!;
  db.insert(reviews).values({ id: 'review-hidden', cardId: target.id, rating: 3, reviewedAt: now.toISOString() }).run();
  const todayBefore = getTodayView(now, db);

  expect(softDeleteCard(source.id, target.id, db)?.deletedAt).toBeTruthy();
  const lessonAfter = getLessonView(source.id, 'read', db)!;
  expect(lessonAfter.sections.flatMap((section) => section.cards).map((card) => card.id)).not.toContain(target.id);
  expect(lessonAfter.mastery.total).toBe(lessonBefore.mastery.total - 1);
  const sourceAfter = getLibraryView(db).groups.flatMap((group) => group.sources).find((row) => row.id === source.id)!;
  expect(sourceAfter.cards).toBe(lessonBefore.mastery.total - 1);
  expect(db.select().from(reviews).all().some((review) => review.id === 'review-hidden')).toBe(true);
  expect(getTodayView(now, db).due).toBeLessThanOrEqual(todayBefore.due);
});

it('moves a source into another deck and hides a deck after its last source is deleted', () => {
  const react = db.select().from(sources).where(eq(sources.title, 'React 状态管理清单')).get()!;
  const redisDeck = db.select().from(sources).where(eq(sources.title, 'Redis 高频面试题 30 问')).get()!;
  moveSource(react.id, redisDeck.deckId!, db);
  const moved = getLibraryView(db);
  expect(moved.groups.find((group) => group.deck.name === 'React')).toBeUndefined();
  // B-MG-08/B-MG-13: the empty theme keeps its record and is still a move target, in creation order.
  expect(moved.decks.map((deck) => deck.name)).toEqual(['Redis', '计算机网络', 'Java 并发', 'React']);
  expect(moved.decks.find((deck) => deck.name === 'React')).toMatchObject({ cards: 0, mastery: 0 });
  expect(moved.groups.find((group) => group.deck.name === 'Redis')!.sources.map((row) => row.title))
    .toEqual(['Redis 高频面试题 30 问', 'React 状态管理清单']);

  deleteSource(react.id, db);
  const after = getLibraryView(db);
  expect(after.sourceCount).toBe(6);
  expect(after.groups.find((group) => group.deck.name === 'React')).toBeUndefined();
  expect(getTodayView(now, db).decks.find((deck) => deck.name === 'React')).toMatchObject({ cards: 0, mastery: 0 });
});
