// @vitest-environment node
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { checkEntry, fileName, parseCorpus, runCheck } from './ingest-check';

const corpusPath = 'test/fixtures/ingest/corpus.sample.md';
const baseDir = dirname(resolve(corpusPath));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('reads the corpus table and skips the header, separator and empty rows', () => {
  const rows = parseCorpus(readFileSync(corpusPath, 'utf8'));
  expect(rows.map((row) => row.index)).toEqual(['1', '2', '3', '4', '5']);
  expect(rows[0]).toEqual({
    index: '1',
    type: '中文面试题合集（问答列表）',
    entry: 'blog-qa.html',
    expect: '正文完整，识别为面试题集',
  });
  expect(rows[3]).toMatchObject({ entry: 'text.pdf', expect: '正文完整，按书签分节' });
  expect(parseCorpus('| # | 类型 | 链接或文件 | 预期 | 用于 |\n|---|---|---|---|---|\n| 1 | a |  | b | c |')).toEqual([]);
});

it('checks every local sample without touching the network', async () => {
  const network = vi.fn(() => {
    throw new Error('network is not allowed in tests');
  });
  vi.stubGlobal('fetch', network);
  const rows = parseCorpus(readFileSync(corpusPath, 'utf8'));
  const results = [];
  for (const row of rows) results.push(await checkEntry(row, baseDir));
  expect(network).not.toHaveBeenCalled();
  expect(results.map((result) => result.status)).toEqual(['ok', 'ok', 'failed', 'ok', 'failed']);
  expect(results[0]!).toMatchObject({ kind: 'html', chunks: 12 });
  expect(results[2]!.failure).toMatchObject({ reason: 'thin', step: 'extract' });
  expect(results[4]!.failure).toMatchObject({ reason: 'scanned', step: 'extract' });
  expect(results[3]!.source?.sections[0]).toMatchObject({ pageStart: 1, pageEnd: 2 });
});

it('writes one file per source and a summary report', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'shixi-ingest-check-'));
  vi.spyOn(console, 'log').mockImplementation(() => {});
  try {
    const summary = await runCheck(corpusPath, { outRoot: dir, now: new Date(2026, 11, 4) });
    expect(summary.dir).toBe(join(dir, '2026-12-04'));
    expect(readdirSync(summary.dir).sort()).toEqual([
      '01.md',
      '02.md',
      '03.md',
      '04.md',
      '05.md',
      'report.md',
    ]);
    const report = readFileSync(join(summary.dir, 'report.md'), 'utf8');
    expect(report).toContain('| [1](01.md) | 中文面试题合集（问答列表） | 正文完整，识别为面试题集 | 成功 · 847 字 · 12 节 · 12 块 |  |');
    expect(report).toContain('| [3](03.md) | 只有脚本外壳的页面 | 正文太少 | 失败 | 正文太少 |');
    const failed = readFileSync(join(summary.dir, '03.md'), 'utf8');
    expect(failed).toContain('- 失败原因：正文太少');
    expect(failed).toContain('- 出错步骤：提取正文');
    expect(failed).toContain('- 日志详情：正文只有 0 字');
    const passed = readFileSync(join(summary.dir, '01.md'), 'utf8');
    expect(passed).toContain('- 标题：Redis 高频面试题 12 问 · 示例博客');
    expect(passed).toContain('## 分节');
    expect(passed).toContain('## 正文前 600 字');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it('reports an unsupported entry as an unexpected failure', async () => {
  const result = await checkEntry({ index: '9', type: 'x', entry: 'notes.txt', expect: '' }, baseDir);
  expect(result).toMatchObject({ status: 'failed', error: 'unsupported entry' });
  expect(fileName({ index: '9', type: 'x', entry: '', expect: '' })).toBe('09.md');
});