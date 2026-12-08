// @vitest-environment node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type Db } from '@/lib/db/client';
import { createSource, finishRun, startRun } from '@/lib/db/repo';
import { FakeModelClient } from '@/lib/distill/client';
import { executePipeline } from '@/lib/distill/pipeline';
import { getImportView } from './live-import';

const text = 'TCP 三次握手建立连接。HTTP 缓存分为强缓存和协商缓存。CDN 回源会增加延迟。\n\n'
  + '补充学习资料。'.repeat(30);

let dir: string;
let db: Db;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shixi-import-view-'));
  db = openDatabase(path.join(dir, 'test.db'));
});

afterEach(() => {
  db.$client.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

function source() {
  const row = createSource({
    deckId: null, kind: 'text', title: '资料', status: 'running',
    options: { deck: 'auto', kind: 'auto', size: 'standard' },
  }, db);
  const run = startRun(row.id, db);
  return { row, run };
}

describe('import view', () => {
  it('renders the idle form with deck options and automatic defaults', () => {
    const view = getImportView(undefined, db);
    expect(view.phase).toBe('idle');
    expect(view.mode).toBe('link');
    expect(view.options).toMatchObject({ deck: 'auto', kind: 'auto', size: 'standard' });
    expect(view.options.decks).toEqual([]);
  });

  it('shows the running log, then pending drafts after the pipeline', async () => {
    const { row, run } = source();
    await executePipeline(row.id, run.id, {
      mode: 'text', text, kind: 'auto', size: 'standard',
    }, { db, client: new FakeModelClient({ fixtureDir: 'test/fixtures/model', classifyFixture: 'classify-article', distillFixture: 'distill-article' }) });
    const view = getImportView(row.id, db);
    expect(view).toMatchObject({ sourceId: row.id, phase: 'review', mode: 'text' });
    expect(view.log.map((line) => line.step)).toEqual(['extract', 'classify', 'distill', 'verify', 'lesson']);
    expect(view.summary).toMatchObject({ kind: 'done' });
    expect(view.drafts!.total).toBeGreaterThan(0);
    expect(view.drafts!.rows.every((draft) => draft.verified)).toBe(true);
    expect(view.input.text).toContain('TCP 三次握手');
  });

  it('shows the error reason and stopped summary for a failed source', () => {
    const row = createSource({
      deckId: null, kind: 'text', title: '失败资料', status: 'failed', failReason: 'api',
      options: { deck: 'auto', kind: 'auto', size: 'standard' },
    }, db);
    const run = startRun(row.id, db);
    finishRun(run.id, { status: 'failed', seconds: 1.2 }, db);
    const view = getImportView(row.id, db);
    expect(view.phase).toBe('error');
    expect(view.error).toEqual({ reason: 'api' });
    expect(view.summary).toEqual({ kind: 'stopped' });
  });
});