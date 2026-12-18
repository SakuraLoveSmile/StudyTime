import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { expect, test, type Page } from '@playwright/test';
import { acquireSeedLock, e2eDbPath, releaseSeedLock, seedE2E } from './seed';

test.setTimeout(120_000);

test.beforeEach(async () => {
  await acquireSeedLock();
  seedE2E();
});
test.afterEach(() => releaseSeedLock());

function unzipStore(buffer: Buffer): Map<string, Buffer> {
  const eocd = buffer.length - 22;
  expect(buffer.readUInt32LE(eocd)).toBe(0x06054b50);
  const count = buffer.readUInt16LE(eocd + 10);
  let cursor = buffer.readUInt32LE(eocd + 16);
  const entries = new Map<string, Buffer>();
  for (let index = 0; index < count; index += 1) {
    expect(buffer.readUInt32LE(cursor)).toBe(0x02014b50);
    const method = buffer.readUInt16LE(cursor + 10);
    const size = buffer.readUInt32LE(cursor + 24);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const localOffset = buffer.readUInt32LE(cursor + 42);
    const name = buffer.subarray(cursor + 46, cursor + 46 + nameLength).toString('ascii');
    cursor += 46 + nameLength + extraLength + commentLength;
    expect(method).toBe(0);
    const localNameLength = buffer.readUInt16LE(localOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localOffset + 28);
    const start = localOffset + 30 + localNameLength + localExtraLength;
    entries.set(name, buffer.subarray(start, start + size));
  }
  return entries;
}

function exportResponseFor(kind: 'backup' | 'csv', bytes = Buffer.from([80, 75, 3, 4])) {
  const backup = kind === 'backup';
  const digest = createHash('sha256').update(bytes).digest('hex');
  return {
    status: 200,
    headers: {
      'Content-Type': backup ? 'application/zip' : 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${backup ? 'shixi-backup-20261217T000000Z.zip' : 'shixi-anki-20261217T000000Z.csv'}"`,
      'X-Shixi-Bytes': String(bytes.byteLength),
      'X-Shixi-SHA256': digest,
      'Cache-Control': 'private, no-store, no-transform',
      'X-Content-Type-Options': 'nosniff',
    },
    body: bytes,
  };
}

async function downloadBytes(download: import('@playwright/test').Download): Promise<Buffer> {
  const path = await download.path();
  expect(path).not.toBeNull();
  return readFileSync(path as string);
}

async function realExport(page: Page, kind: 'backup' | 'csv') {
  const downloadPromise = page.waitForEvent('download');
  const responsePromise = page.waitForResponse((response) => response.url().endsWith(`/api/exports/${kind}`)
    && response.request().method() === 'POST');
  await page.getByTestId(kind === 'backup' ? 'ex-backup' : 'ex-anki').click();
  const [download, response] = await Promise.all([downloadPromise, responsePromise]);
  const bytes = await downloadBytes(download);
  const request = response.request();
  expect(request.headers()['x-shixi-export']).toBe('1');
  expect(request.postData()).toBeNull();
  expect(response.status()).toBe(200);
  const headers = response.headers();
  expect(headers['content-type']).toBe(kind === 'backup' ? 'application/zip' : 'text/csv; charset=utf-8');
  expect(headers['content-disposition']).toMatch(kind === 'backup'
    ? /^attachment; filename="shixi-backup-\d{8}T\d{6}Z\.zip"$/
    : /^attachment; filename="shixi-anki-\d{8}T\d{6}Z\.csv"$/);
  expect(headers['cache-control']).toBe('private, no-store, no-transform');
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['x-shixi-bytes']).toBe(String(bytes.byteLength));
  expect(headers['x-shixi-sha256']).toBe(createHash('sha256').update(bytes).digest('hex'));
  expect(headers['access-control-allow-origin']).toBeUndefined();
  expect(headers['location']).toBeUndefined();
  return { download, bytes, headers };
}

test('I-01/I-02/I-05/I-06 B-01/B-02 real backup ZIP and CSV downloads are single, complete and verified', async ({ page }) => {
  const downloads: string[] = [];
  page.on('download', (download) => downloads.push(download.suggestedFilename()));
  await page.goto('/settings');
  await expect(page.getByTestId('ex-section')).toBeVisible();
  await expect(page.getByTestId('ex-status')).toBeHidden();
  await expect(page.getByTestId('ex-retry')).toBeHidden();

  const backup = await realExport(page, 'backup');
  expect(backup.download.suggestedFilename()).toMatch(/^shixi-backup-\d{8}T\d{6}Z\.zip$/);
  expect(backup.bytes.subarray(0, 2).toString('ascii')).toBe('PK');
  const entries = unzipStore(backup.bytes);
  expect([...entries.keys()]).toEqual(['shixi.sqlite', 'shixi.json']);
  const sqliteBytes = entries.get('shixi.sqlite') as Buffer;
  expect(sqliteBytes.subarray(0, 15).toString('ascii')).toBe('SQLite format 3');
  const json = JSON.parse((entries.get('shixi.json') as Buffer).toString('utf8')) as {
    schemaVersion: number; sources: unknown[]; cards: unknown[]; reviews: unknown[];
  };
  expect(json.schemaVersion).toBe(1);
  expect(json.sources.length).toBeGreaterThan(0);
  expect(json.cards.length).toBeGreaterThan(0);
  expect(json.reviews.length).toBeGreaterThan(0);
  await expect(page.getByTestId('ex-status')).toContainText('导出完成');
  await expect(page.getByTestId('ex-status')).toContainText('数据库副本和 JSON已生成。请在浏览器的下载记录中查看。');
  await expect(page.getByTestId('ex-backup')).toHaveText('导出备份');
  await expect(page.getByTestId('ex-anki')).toHaveText('导出 Anki CSV');
  expect(downloads).toHaveLength(1);

  const csv = await realExport(page, 'csv');
  expect(csv.download.suggestedFilename()).toMatch(/^shixi-anki-\d{8}T\d{6}Z\.csv$/);
  const csvText = csv.bytes.toString('utf8');
  expect(csvText.startsWith('#separator:Comma\r\n#html:false\r\n#columns:Front,Back\r\n')).toBe(true);
  expect(csvText.length).toBeGreaterThan(50);
  await expect(page.getByTestId('ex-status')).toContainText('Anki CSV已生成。请在浏览器的下载记录中查看。');
  await expect(page.getByTestId('ex-retry')).toBeHidden();
  expect(downloads).toHaveLength(2);

  await page.reload();
  await expect(page.getByTestId('ex-status')).toBeHidden();
  await expect(page.getByTestId('ex-backup')).toBeEnabled();
  await expect(page.getByTestId('ex-anki')).toBeEnabled();
});

test('B-03/I-03/I-04 failure shows Retry, rejected payload never downloads, Retry repeats the failed kind', async ({ page }) => {
  let requests = 0;
  let mode: 'fail' | 'corrupt' | 'pass' = 'fail';
  await page.route('**/api/exports/**', async (route) => {
    requests += 1;
    if (mode === 'fail') {
      await route.fulfill({ status: 500, json: { code: 'EXPORT_FAILED' } });
      return;
    }
    if (mode === 'corrupt') {
      const good = exportResponseFor('backup');
      await route.fulfill({ ...good, headers: { ...good.headers, 'X-Shixi-SHA256': '0'.repeat(64) } });
      return;
    }
    await route.continue();
  });
  const downloads: string[] = [];
  page.on('download', (download) => downloads.push(download.suggestedFilename()));
  await page.goto('/settings');
  await page.getByTestId('ex-backup').click();
  await expect(page.getByTestId('ex-status')).toContainText('导出失败');
  await expect(page.getByTestId('ex-status')).toContainText('数据库副本和 JSON未生成，可重试。');
  await expect(page.getByTestId('ex-retry')).toBeVisible();
  await expect(page.getByTestId('ex-retry')).toBeFocused();
  await expect(page.getByTestId('ex-backup')).toBeEnabled();
  await expect(page.getByTestId('ex-anki')).toBeEnabled();
  expect(downloads).toHaveLength(0);
  expect(requests).toBe(1);

  mode = 'corrupt';
  await page.getByTestId('ex-retry').click();
  await expect(page.getByTestId('ex-status')).toContainText('导出失败');
  await expect(page.getByTestId('ex-retry')).toBeVisible();
  expect(requests).toBe(2);
  expect(downloads).toHaveLength(0);

  mode = 'pass';
  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('ex-retry').click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^shixi-backup-\d{8}T\d{6}Z\.zip$/);
  await expect(page.getByTestId('ex-status')).toContainText('导出完成');
  await expect(page.getByTestId('ex-retry')).toBeHidden();
  await expect(page.getByTestId('ex-status')).toContainText('数据库副本和 JSON已生成。请在浏览器的下载记录中查看。');
  expect(requests).toBe(3);
  expect(downloads).toHaveLength(1);
});

test('B-04/I-09 busy locks both actions, ignores repeated activation and allows a new kind after settle', async ({ page }) => {
  let requests = 0;
  let release: (() => void) | null = null;
  await page.route('**/api/exports/**', async (route) => {
    requests += 1;
    if (requests === 1) {
      await new Promise<void>((resolve) => { release = resolve; });
    }
    const kind = route.request().url().endsWith('/csv') ? 'csv' : 'backup';
    await route.fulfill(exportResponseFor(kind));
  });
  const downloads: string[] = [];
  page.on('download', (download) => downloads.push(download.suggestedFilename()));
  await page.goto('/settings');
  await page.getByTestId('ex-backup').click();
  await expect(page.getByTestId('ex-backup')).toBeDisabled();
  await expect(page.getByTestId('ex-anki')).toBeDisabled();
  await expect(page.getByTestId('ex-backup')).toHaveText('导出中…');
  await expect(page.getByTestId('ex-backup')).toHaveAttribute('aria-busy', 'true');
  await expect(page.getByTestId('ex-anki')).not.toHaveAttribute('aria-busy', 'true');
  await expect(page.getByTestId('ex-status')).toContainText('正在导出…');
  await page.getByTestId('ex-backup').dispatchEvent('click');
  await page.getByTestId('ex-anki').dispatchEvent('click');
  expect(requests).toBe(1);
  expect(downloads).toHaveLength(0);
  (release as (() => void) | null)?.();
  await expect(page.getByTestId('ex-status')).toContainText('导出完成');
  expect(downloads).toHaveLength(1);
  await page.getByTestId('ex-anki').click();
  await expect(page.getByTestId('ex-status')).toContainText('导出完成');
  await expect(page.getByTestId('ex-status')).toContainText('Anki CSV已生成。');
  expect(requests).toBe(2);
  expect(downloads).toHaveLength(2);
});

test('B-08/I-10 leaving Settings invalidates in-flight work and a late completion never downloads or changes the new visit', async ({ page }) => {
  let requests = 0;
  let release: (() => void) | null = null;
  await page.route('**/api/exports/**', async (route) => {
    requests += 1;
    if (requests === 1) {
      await new Promise<void>((resolve) => { release = resolve; });
      try { await route.fulfill(exportResponseFor('backup')); } catch { /* request was aborted by leaving the view */ }
      return;
    }
    await route.continue();
  });
  const downloads: string[] = [];
  page.on('download', (download) => downloads.push(download.suggestedFilename()));
  await page.goto('/settings');
  await page.getByTestId('ex-backup').click();
  await expect(page.getByTestId('ex-status')).toContainText('正在导出…');
  await page.locator('[data-testid="sh-nav-item"][data-target="today"]').click();
  await expect(page).toHaveURL('/');
  await page.locator('[data-testid="sh-nav-item"][data-target="settings"]').click();
  await expect(page).toHaveURL('/settings');
  await expect(page.getByTestId('ex-status')).toBeHidden();
  await expect(page.getByTestId('ex-backup')).toBeEnabled();
  await expect(page.getByTestId('ex-anki')).toBeEnabled();
  (release as (() => void) | null)?.();
  await page.waitForTimeout(250);
  expect(downloads).toHaveLength(0);
  await expect(page.getByTestId('ex-status')).toBeHidden();
  await expect(page.getByTestId('ex-retry')).toBeHidden();
  expect(requests).toBe(1);

  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('ex-anki').click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^shixi-anki-\d{8}T\d{6}Z\.csv$/);
  await expect(page.getByTestId('ex-status')).toContainText('导出完成');
  expect(downloads).toHaveLength(1);
  expect(requests).toBe(2);
});

test('I-14/B-06 real committed WAL fixture exports into the ZIP snapshot and JSON without touching the live rows', async ({ page }) => {
  const dbPath = e2eDbPath();
  const marker = `wal-e2e-${Date.now()}`;
  const writer = new Database(dbPath);
  writer.pragma('wal_autocheckpoint = 0');
  try {
    writer.prepare(
      `INSERT INTO sources (id, deck_id, kind, title, url, file_name, material, status, fail_reason, progress, page, pages, options, created_at)
       VALUES (?, NULL, 'web', ?, ?, NULL, 'qa', 'ready', NULL, 100, NULL, NULL, '{"deck":"auto"}', '2026-12-17T00:00:00.000Z')`,
    ).run(`${marker}-src`, `${marker}-title`, `https://example.test/wal?access=${marker}`);
    writer.prepare(
      `INSERT INTO cards (id, source_id, lesson_section_id, idx, q, one, pts, deep, followups, difficulty, kind, quote,
        quote_before, quote_after, quote_verified, where_kind, where_n, where_title, where_page, status, created_at,
        adopted_at, paused_at, deleted_at)
       VALUES (?, ?, NULL, 1, ?, ?, '[]', '', '[]', 1, 'qa', '', '', '', 0, 'section', NULL, NULL, NULL,
        'adopted', '2026-12-17T00:00:00.000Z', '2026-12-17T00:00:00.000Z', NULL, NULL)`,
    ).run(`${marker}-card`, `${marker}-src`, `${marker}-question`, `${marker}-answer`);
    writer.prepare(
      `INSERT INTO reviews (id, card_id, rating, reviewed_at) VALUES (?, ?, 3, '2026-12-17T00:00:00.000Z')`,
    ).run(`${marker}-rev`, `${marker}-card`);
    const mainBytes = readFileSync(dbPath);
    expect(mainBytes.includes(Buffer.from(marker))).toBe(false);
    expect(readFileSync(`${dbPath}-wal`).includes(Buffer.from(marker))).toBe(true);

    await page.goto('/settings');
    const backup = await realExport(page, 'backup');
    const entries = unzipStore(backup.bytes);
    const json = JSON.parse((entries.get('shixi.json') as Buffer).toString('utf8')) as {
      sources: { id: string; url: string }[];
      cards: { id: string; q: string; one: string }[];
      reviews: { id: string; card_id: string }[];
    };
    expect(json.sources.find((source) => source.id === `${marker}-src`)?.url).toContain(marker);
    expect(json.cards.find((card) => card.id === `${marker}-card`)).toMatchObject({
      q: `${marker}-question`, one: `${marker}-answer`,
    });
    expect(json.reviews.find((review) => review.id === `${marker}-rev`)?.card_id).toBe(`${marker}-card`);

    const dir = mkdtempSync(join(tmpdir(), 'shixi-e2e-export-'));
    try {
      const snapshotPath = join(dir, 'shixi.sqlite');
      writeFileSync(snapshotPath, entries.get('shixi.sqlite') as Buffer);
      const snapshot = new Database(snapshotPath, { readonly: true, fileMustExist: true });
      try {
        expect(snapshot.pragma('integrity_check')).toEqual([{ integrity_check: 'ok' }]);
        expect(snapshot.pragma('foreign_key_check')).toEqual([]);
        expect((snapshot.prepare('SELECT count(*) AS c FROM cards WHERE id = ?').get(`${marker}-card`) as { c: number }).c).toBe(1);
      } finally {
        snapshot.close();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }

    const csv = await realExport(page, 'csv');
    const csvText = csv.bytes.toString('utf8');
    expect(csvText).toContain(`${marker}-question`);
    expect(csvText).toContain(`${marker}-answer`);
    expect(csvText).toContain('"');
    expect(csvText).toMatch(/\r\n/);
    await expect(page.getByTestId('ex-status')).toContainText('导出完成');
  } finally {
    writer.close();
  }
});
