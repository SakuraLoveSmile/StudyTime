import { expect, test } from '@playwright/test';
import { eq } from 'drizzle-orm';
import { cards, decks, sources } from '../../src/lib/db/schema';
import { insertDrafts } from '../../src/lib/db/repo';
import { acquireSeedLock, releaseSeedLock, seedE2E, withE2EDb } from './seed';

test.setTimeout(120_000);

test.beforeEach(async () => {
  await acquireSeedLock();
  seedE2E();
});
test.afterEach(() => releaseSeedLock());

test('deletes the G4 metadata card and pauses/resumes a card from the lesson', async ({ page }) => {
  const question = '这份 Java 并发编程面渣逆袭资料的篇幅和题量是多少？';
  const seeded = withE2EDb((db) => {
    const source = db.select().from(sources).where(eq(sources.title, '深入理解 JVM 第 3 章.pdf')).get()!;
    const section = db.$client.prepare('select id from lesson_sections where source_id = ? order by idx limit 1')
      .get(source.id) as { id: string };
    const card = insertDrafts(source.id, [{
      q: question,
      one: '资料约 3 万字、60 道题，分 12 个章节。',
      pts: ['约 3 万字', '60 道题', '12 个章节'],
      deep: '这是资料元信息，不是知识点。',
      followups: [],
      difficulty: 1,
      kind: 'fact',
      quote: '这份资料共 60 道题',
      quoteVerified: true,
      where: { kind: 'section', n: 1, title: '并发基础' },
      lessonSectionId: section.id,
    }], db)[0]!;
    db.update(cards).set({ status: 'adopted', adoptedAt: new Date().toISOString() }).where(eq(cards.id, card.id)).run();
    return { sourceId: source.id, cardId: card.id };
  });

  await page.goto(`/lesson/${seeded.sourceId}`);
  const card = page.locator(`[data-testid="ls-card"][data-card="${seeded.cardId}"]`);
  await card.getByTestId('ls-card-head').click();
  await expect(card.getByTestId('mg-card-manage')).toBeVisible();
  await card.getByTestId('mg-card-manage').click();
  await card.getByTestId('mg-card-pause').click();
  await expect(card.getByTestId('mg-card-paused')).toHaveText('已暂停');
  await expect.poll(() => withE2EDb((db) => db.select().from(cards).where(eq(cards.id, seeded.cardId)).get()!.pausedAt)).toBeTruthy();

  await card.getByTestId('mg-card-manage').click();
  await card.getByTestId('mg-card-resume').click();
  await expect(card.getByTestId('mg-card-paused')).toHaveCount(0);
  await expect.poll(() => withE2EDb((db) => db.select().from(cards).where(eq(cards.id, seeded.cardId)).get()!.pausedAt)).toBeNull();

  await card.getByTestId('mg-card-manage').click();
  await card.getByTestId('mg-card-delete').click();
  await expect(page.getByTestId('mg-card-confirm')).toBeVisible();
  await page.getByTestId('mg-card-confirm-cancel').click();
  await expect(page.getByTestId('mg-card-confirm')).toHaveCount(0);
  await card.getByTestId('mg-card-manage').click();
  await card.getByTestId('mg-card-delete').click();
  await page.getByTestId('mg-card-confirm-ok').click();
  await expect(card).toHaveCount(0);
  await expect.poll(() => withE2EDb((db) => db.select().from(cards).where(eq(cards.id, seeded.cardId)).get()!.deletedAt)).toBeTruthy();
});

test('renames a theme, moves its source and shows the empty theme on Today', async ({ page }) => {
  await page.goto('/library');
  const source = page.locator('[data-testid="mg-source-row"]').filter({ hasText: 'React 状态管理清单' });
  await expect(page.locator('[data-testid="mg-source-row"][data-state="running"]').getByTestId('mg-source-manage')).toHaveCount(0);
  await source.getByTestId('mg-source-manage').click();
  await source.getByTestId('mg-source-rename').click();
  await expect(page.getByTestId('mg-rename-input')).toHaveValue('React');
  await page.getByTestId('mg-rename-input').fill('Redis');
  await expect(page.getByTestId('mg-rename-error')).toHaveText('已经有同名主题');
  await expect(page.getByTestId('mg-rename-save')).toHaveAttribute('aria-disabled', 'true');
  await page.getByTestId('mg-rename-input').fill('React 架构');
  await page.getByTestId('mg-rename-save').click();
  await expect(page.getByTestId('lb-group-name').filter({ hasText: 'React 架构' })).toBeVisible();
  await expect.poll(() => withE2EDb((db) => db.select().from(decks).where(eq(decks.name, 'React 架构')).get()?.nameKey)).toBe('react 架构');

  const renamed = page.locator('[data-testid="mg-source-row"]').filter({ hasText: 'React 状态管理清单' });
  await renamed.getByTestId('mg-source-manage').click();
  await renamed.getByTestId('mg-source-move').click();
  await expect(page.getByTestId('mg-move-select').locator('option:checked')).toHaveText('Redis');
  // B-MG-10: Enter submits the move dialog.
  await page.getByTestId('mg-move-select').press('Enter');
  await expect(page.locator('[data-testid="lb-group"][data-deck="React 架构"]')).toHaveCount(0);
  const redisSource = page.locator('[data-testid="lb-group"][data-deck="Redis"] [data-testid="mg-source-row"]').filter({ hasText: 'React 状态管理清单' });
  await expect(redisSource).toHaveCount(1);

  // B-MG-13: the empty theme is still a move target, in creation order.
  const redis = page.locator('[data-testid="mg-source-row"]').filter({ hasText: 'Redis 高频面试题 30 问' });
  await redis.getByTestId('mg-source-manage').click();
  await redis.getByTestId('mg-source-move').click();
  await expect(page.getByTestId('mg-move-select').locator('option')).toHaveText(['计算机网络', 'Java 并发', 'React 架构']);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('mg-move')).toHaveCount(0);

  // B-MG-05: renaming onto the empty theme conflicts by name_key.
  await redis.getByTestId('mg-source-manage').click();
  await redis.getByTestId('mg-source-rename').click();
  await page.getByTestId('mg-rename-input').fill('React 架构');
  await expect(page.getByTestId('mg-rename-error')).toHaveText('已经有同名主题');
  await expect(page.getByTestId('mg-rename-save')).toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Escape');

  await page.goto('/');
  const react = page.getByTestId('td-deck-row').filter({ hasText: 'React 架构' });
  await expect(react.getByTestId('td-deck-count')).toHaveText('0 张');
  await expect(react.getByTestId('td-deck-pct')).toHaveText('掌握 0%');
});

test('deletes a source after confirmation and hides its empty theme', async ({ page }) => {
  const seeded = withE2EDb((db) => {
    const source = db.select().from(sources).where(eq(sources.title, 'React 状态管理清单')).get()!;
    return { sourceId: source.id, deckId: source.deckId! };
  });
  await page.goto('/library');
  const row = page.locator('[data-testid="mg-source-row"]').filter({ hasText: 'React 状态管理清单' });
  // B-MG-16: a deck that keeps other sources shows no theme impact note.
  const javaRow = page.locator('[data-testid="mg-source-row"]').filter({ hasText: 'Java 并发 AQS 源码笔记' });
  await javaRow.getByTestId('mg-source-manage').click();
  await javaRow.getByTestId('mg-source-delete').click();
  await expect(page.getByTestId('mg-source-confirm-warn')).toBeVisible();
  await expect(page.getByTestId('mg-source-confirm-theme')).toHaveCount(0);
  await page.getByTestId('mg-source-confirm-cancel').click();
  await row.getByTestId('mg-source-manage').click();
  await row.getByTestId('mg-source-delete').click();
  await expect(page.getByTestId('mg-source-confirm-warn')).toContainText('16 张卡片');
  await expect(page.getByTestId('mg-source-confirm-warn')).toContainText('全部复习记录');
  await expect(page.getByTestId('mg-source-confirm-theme')).toContainText('React');
  await page.getByTestId('mg-source-confirm-ok').click();
  await expect(page.locator('[data-testid="lb-group"][data-deck="React"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="mg-source-row"]').filter({ hasText: 'React 状态管理清单' })).toHaveCount(0);
  expect(withE2EDb((db) => db.select().from(sources).where(eq(sources.id, seeded.sourceId)).get())).toBeUndefined();
  expect(withE2EDb((db) => db.select().from(cards).where(eq(cards.sourceId, seeded.sourceId)).all())).toHaveLength(0);
  expect(withE2EDb((db) => db.select().from(decks).where(eq(decks.id, seeded.deckId)).get()?.name)).toBe('React');

  await page.goto('/');
  const react = page.getByTestId('td-deck-row').filter({ hasText: 'React' });
  await expect(react.getByTestId('td-deck-count')).toHaveText('0 张');
  await expect(react.getByTestId('td-deck-pct')).toHaveText('掌握 0%');
});