import { expect, it } from 'vitest';
import { manifest, reviewEditManifestSnapshot } from '../../../../scripts/frame-matrix';
import { fixtureView } from './index';

it('adapts each of the 20 frame states and rejects unknown names', () => {
  expect(manifest.states).toHaveLength(20);
  for (const state of manifest.states) {
    const frame = fixtureView(state);
    const screen = frame.shell.screen;
    if (screen === 'settings') throw new Error('settings fixture states belong to the UI stage');
    expect(frame[screen]).toBeDefined();
  }
  for (const state of ['nope', 'toString']) expect(() => fixtureView(state)).toThrow('Unknown frame state');
});

it('passes through aggregate counts, queue totals, open cards and raw intervals', () => {
  const edge = fixtureView('today-edge');
  expect(edge.shell.due).toBe(1284);
  expect(edge.today?.due).toBe(1284);
  expect(edge.today?.heat).toHaveLength(112);
  expect(edge.today?.recent[2].reason).toBe('login');
  const drafts = fixtureView('import-review').import?.drafts;
  expect(drafts?.total).toBe(34);
  expect(drafts?.rows.map(row => row.verified)).toEqual([false, true, true, true]);
  expect(fixtureView('import-running').import?.log.at(-1)).not.toHaveProperty('seconds');
  expect(fixtureView('import-running').import?.log[0].seconds).toBe(0.8);
  expect(fixtureView('review-answer').review?.intervals).toEqual([600000, 86400000, 259200000, 691200000]);
  const read = fixtureView('lesson-read').lesson!;
  expect(read.sections.map(section => section.count)).toEqual([6, 7, 5, 6, 6]);
  expect(fixtureView('lesson-source').lessonOpen).toEqual({ cardId: read.sections[0].cards[0].id, tab: 'pts', source: true });
  expect(fixtureView('library').library?.groups[0].sources[0].id).toBe(read.sourceId);
  expect(fixtureView('first-run').shell.due).toBe(0);
});

it('adapts the eight P1-03 management frames', () => {
  const states = ['lesson-card-menu', 'lesson-card-paused', 'lesson-delete-card', 'library-source-menu', 'library-move-source', 'library-rename-deck', 'library-delete-source', 'today-empty-theme'];
  for (const state of states) {
    const frame = fixtureView(state);
    const screen = frame.shell.screen;
    if (screen === 'settings') throw new Error('settings fixture states belong to the UI stage');
    expect(frame[screen]).toBeDefined();
  }
  expect(fixtureView('lesson-card-menu').manage).toEqual({ kind: 'card-menu', cardId: 'java-meta' });
  expect(fixtureView('lesson-card-paused').lesson!.sections.flatMap((section) => section.cards)
    .find((card) => card.id === 'java-meta')?.paused).toBe(true);
  expect(fixtureView('library-source-menu').manage).toEqual({ kind: 'source-menu', sourceId: 'Redis 高频面试题 30 问' });
  expect(fixtureView('library-rename-deck').manage).toMatchObject({ kind: 'rename-deck', deckId: 'React', name: 'Redis' });
  expect(fixtureView('today-empty-theme').today!.decks.find((deck) => deck.name === 'React')).toMatchObject({ cards: 0, mastery: 0 });
});

it('adapts the eight P1-04 settings frames with scale overrides and computed due counts', () => {
  const states = ['settings-default', 'settings-saved', 'settings-error', 'settings-models-fetching', 'settings-models-loaded', 'settings-models-error', 'settings-reset', 'settings-theme-dark'];
  for (const state of states) {
    const frame = fixtureView(state);
    expect(frame.shell.screen).toBe('settings');
    expect(frame.settings).toBeDefined();
    expect(frame.shell.due).toBe(frame.settings!.today.due);
  }
  const saved = fixtureView('settings-saved').settings!;
  expect(saved.today.due).toBe(33);
  expect(saved.dailyNewLimit).toBe(30);
  expect(saved.fontScale).toBe(1.15);
  expect(saved.modelId).toBe('auto/qwen4-max');
  const loaded = fixtureView('settings-models-loaded').settings!;
  expect(loaded.modelOptions).toHaveLength(17);
  expect(fixtureView('settings-error').settings!.dailyNewError).toBe('请输入 5 到 100 之间的整数。');
  const scaled = fixtureView('settings-default', { scale: 1.25 }).settings!;
  expect(scaled.fontScale).toBe(1.25);
  expect(fixtureView('settings-theme-dark').settings!.theme).toBe('dark');
});


it('adapts the 34 P2-09 review-edit states under the fx- prefix without disturbing base states', () => {
  expect(reviewEditManifestSnapshot.states).toHaveLength(34);
  for (const state of reviewEditManifestSnapshot.states) {
    const frame = fixtureView(`fx-${state}`);
    expect(frame.shell.screen).toMatch(/^(review|today|lesson|library)$/);
    expect(frame.waiting ?? frame.review ?? frame.today ?? frame.lesson ?? frame.library).toBeDefined();
  }
  expect(fixtureView('fx-review-question').review?.total).toBe(24);
  expect(fixtureView('fx-fix-edge').waiting?.cards).toHaveLength(12);
  expect(fixtureView('fx-today-marked').today?.marked).toBe(3);
  expect(fixtureView('fx-lesson-own').lesson?.sections[1]?.cards.at(-1)?.own).toBe(true);
  expect(fixtureView('fx-source-delete').library?.groups.flatMap((group) => group.sources).find((source) => source.own)?.own).toBe(1);
  expect(fixtureView('review-marked').shell.screen).toBe('review');
  expect(fixtureView('review-question').review?.total).toBe(23);
  expect(() => fixtureView('fx-not-a-state')).toThrow('Unknown frame state');
});
