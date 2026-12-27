// @vitest-environment node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openDatabase, type Db } from '@/lib/db/client';
import { cards, runs } from '@/lib/db/schema';
import {
  createSource,
  getLatestRun,
  insertDrafts,
  saveSourceText,
  setLesson,
  startRun,
  updateSettings,
} from '@/lib/db/repo';
import type { ModelCallOptions, ModelClient } from './client';
import { FakeModelClient } from './client';
import { executeFollowup } from './followup';
import { executePipeline } from './pipeline';
import { costOf, type TokenUsage } from './pricing';

const text = [
  'TCP 三次握手建立连接，客户端发送 SYN，服务端回复 SYN-ACK，客户端再发送 ACK。',
  'HTTP 缓存分为强缓存和协商缓存，强缓存直接使用本地副本，协商缓存会向服务器确认。',
  'CDN 边缘节点未命中时回源，回源会带来额外的延迟与源站压力。',
].join('\n\n') + '\n\n' + '学习资料继续补充更多细节。'.repeat(10);

let dir = '';
let db: Db;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shixi-model-settings-'));
  db = openDatabase(path.join(dir, 'test.db'));
});

afterEach(() => {
  db.$client.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

function recordingClient(inner: FakeModelClient, seen: (string | undefined)[]): ModelClient {
  const record = (options?: ModelCallOptions): ModelCallOptions | undefined => {
    seen.push(options?.modelId);
    return options;
  };
  return {
    requiresKey: false,
    classify: (input, options) => inner.classify(input, record(options)),
    distill: (input, options) => inner.distill(input, record(options)),
    followup: (input, options) => inner.followup(input, record(options)),
    lesson: (input, options) => inner.lesson(input, record(options)),
  };
}

describe('P1-04 pipeline and followup use the latest stored model ID', () => {
  it('passes settings.modelId to every generation call and to the recorded cost', async () => {
    updateSettings({ modelId: 'auto/qwen4-max' }, db);
    const source = createSource({ kind: 'text', title: '资料', status: 'running' }, db);
    const run = startRun(source.id, db);
    const seen: (string | undefined)[] = [];
    const inner = new FakeModelClient({
      fixtureDir: 'test/fixtures/model', classifyFixture: 'classify-article', distillFixture: 'distill-article',
    });
    await executePipeline(source.id, run.id, { mode: 'text', text, kind: 'auto', size: 'standard' }, {
      db, client: recordingClient(inner, seen),
    });
    expect(seen.length).toBeGreaterThan(0);
    expect(new Set(seen)).toEqual(new Set(['auto/qwen4-max']));
    const finished = db.select().from(runs).where(eq(runs.id, run.id)).get()!;
    expect(finished.status).toBe('done');
    expect(finished.costUsd).toBeCloseTo(costOf('auto/qwen4-max', finished.usage as unknown as TokenUsage), 12);
    expect(finished.costUsd).toBeGreaterThan(0);

    updateSettings({ modelId: 'group/token-plan' }, db);
    const second = createSource({ kind: 'text', title: '资料二', status: 'running' }, db);
    const secondRun = startRun(second.id, db);
    const seenSecond: (string | undefined)[] = [];
    await executePipeline(second.id, secondRun.id, { mode: 'text', text, kind: 'auto', size: 'standard' }, {
      db, client: recordingClient(inner, seenSecond),
    });
    expect(new Set(seenSecond)).toEqual(new Set(['group/token-plan']));
  });

  it('followup reads the latest settings model ID and costs against it', async () => {
    const source = createSource({ kind: 'web', title: 'Redis 持久化', url: 'https://example.dev/aof', status: 'ready' }, db);
    const longText = 'Redis 的持久化有 RDB 和 AOF。开启混合持久化后，AOF 重写时会先把当前数据以 RDB 格式写入文件开头，之后的增量命令再以 AOF 格式追加。';
    saveSourceText(source.id, longText, [{ title: '持久化', start: 0, end: longText.length }], db);
    const sections = setLesson(source.id, ['一', '二', '三'], [{ title: '持久化' }], db);
    const [parent] = insertDrafts(source.id, [{
      q: 'RDB 和 AOF 怎么选？', one: '生产常用混合持久化。', pts: ['RDB', 'AOF'], deep: '按恢复目标选择。',
      followups: ['AOF 重写怎么实现？'], difficulty: 2, kind: 'qa',
      quote: '开启混合持久化后，AOF 重写时会先把当前数据以 RDB 格式写入文件开头',
      quoteVerified: true, where: { kind: 'section', n: 1, title: '持久化' }, lessonSectionId: sections[0]!.id,
    }], db);
    db.update(cards).set({ status: 'adopted', adoptedAt: new Date().toISOString() }).where(eq(cards.id, parent!.id)).run();
    updateSettings({ modelId: 'auto/qwen4-max' }, db);

    const client = new FakeModelClient({ fixtureDir: 'test/fixtures/model' });
    const spy = vi.spyOn(client, 'followup');
    const result = await executeFollowup(source.id, parent!.id, 'AOF 重写怎么实现？', { db, client });
    expect(result).toEqual({ state: 'added' });
    expect(spy).toHaveBeenCalledWith(expect.any(Object), { modelId: 'auto/qwen4-max' });
    const run = getLatestRun(source.id, db)!;
    expect(run.costUsd).toBeCloseTo(costOf('auto/qwen4-max', run.usage as unknown as TokenUsage), 12);
    expect(run.costUsd).toBeGreaterThan(0);
  });
});
