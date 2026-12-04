import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { t } from '@/copy/zh-CN';
import { chunkSections } from '@/lib/ingest/chunk';
import { isIngestError, type IngestFailure } from '@/lib/ingest/errors';
import { extractPdfFile } from '@/lib/ingest/extract-pdf';
import { extractWeb } from '@/lib/ingest/extract-web';
import { fetchPage } from '@/lib/ingest/fetch';
import type { ExtractedSource } from '@/lib/ingest/sections';

export interface CorpusRow {
  index: string;
  type: string;
  entry: string;
  expect: string;
}

/** 读清单表格的「链接或文件」一列；表头、分隔行与空行跳过。 */
export function parseCorpus(markdown: string): CorpusRow[] {
  const rows: CorpusRow[] = [];
  for (const line of markdown.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('|')) continue;
    const cells = trimmed
      .replace(/^\|/u, '')
      .replace(/\|$/u, '')
      .split('|')
      .map((cell) => cell.trim());
    if (cells.length < 4) continue;
    if (cells.every((cell) => cell === '' || /^:?-{2,}:?$/u.test(cell))) continue;
    const [index = '', type = '', entry = '', expected = ''] = cells;
    if (index === '#') continue;
    if (!entry) continue;
    rows.push({ index, type, entry, expect: expected });
  }
  return rows;
}

export type EntryKind = 'web' | 'pdf' | 'html';

export interface EntryResult {
  row: CorpusRow;
  kind: EntryKind;
  status: 'ok' | 'failed';
  source?: ExtractedSource;
  chunks: number;
  failure?: IngestFailure;
  error?: string;
}

function ok(row: CorpusRow, kind: EntryKind, source: ExtractedSource): EntryResult {
  return { row, kind, status: 'ok', source, chunks: chunkSections(source.text, source.sections).length };
}

function failed(row: CorpusRow, kind: EntryKind, error: unknown): EntryResult {
  if (isIngestError(error)) return { row, kind, status: 'failed', chunks: 0, failure: error.failure };
  return { row, kind, status: 'failed', chunks: 0, error: error instanceof Error ? error.message : String(error) };
}

function localPath(entry: string, baseDir: string): string {
  return resolve(baseDir, entry);
}

export async function checkEntry(row: CorpusRow, baseDir: string): Promise<EntryResult> {
  const entry = row.entry;
  if (/^https?:\/\//iu.test(entry)) {
    try {
      const page = await fetchPage(entry);
      return ok(row, 'web', extractWeb(page.html, page.finalUrl));
    } catch (error) {
      return failed(row, 'web', error);
    }
  }
  if (/\.pdf$/iu.test(entry)) {
    try {
      return ok(row, 'pdf', await extractPdfFile(localPath(entry, baseDir)));
    } catch (error) {
      return failed(row, 'pdf', error);
    }
  }
  if (/\.html?$/iu.test(entry)) {
    try {
      const path = localPath(entry, baseDir);
      const html = readFileSync(path, 'utf8');
      return ok(row, 'html', extractWeb(html, pathToFileURL(path).href));
    } catch (error) {
      return failed(row, 'html', error);
    }
  }
  return { row, kind: 'html', status: 'failed', chunks: 0, error: 'unsupported entry' };
}

export function dateStamp(now: Date): string {
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

export function fileName(row: CorpusRow): string {
  const safe = row.index.replace(/[^\w.-]/gu, '_');
  return `${safe.length === 1 ? `0${safe}` : safe}.md`;
}

function resultLine(result: EntryResult): string {
  if (result.status === 'ok' && result.source) {
    return `成功 · ${result.source.chars} 字 · ${result.source.sections.length} 节 · ${result.chunks} 块`;
  }
  return '失败';
}

function reasonLine(result: EntryResult): string {
  if (result.failure) return t(result.failure.shortReasonKey);
  if (result.error) return t('source.reason.unexpected');
  return '';
}

export function sourceMarkdown(result: EntryResult): string {
  const lines = [`# ${result.row.index} · ${result.row.type}`, ''];
  lines.push(`- 序号：${result.row.index}`);
  lines.push(`- 类型：${result.row.type}`);
  lines.push(`- 预期：${result.row.expect}`);
  lines.push(`- 结果：${resultLine(result)}`);
  if (result.source) {
    lines.push(`- 标题：${result.source.title}`);
    lines.push(`- 字数：${result.source.chars}（非空白字符）`);
    lines.push('', '## 分节', '', '| 节 | 节名 | 字符区间 | 页范围 |', '|---|---|---|---|');
    for (const section of result.source.sections) {
      const pages = section.pageStart ? `${section.pageStart}–${section.pageEnd}` : '';
      lines.push(`| ${section.idx} | ${section.title} | ${section.start}–${section.end} | ${pages} |`);
    }
    lines.push('', '## 正文前 600 字', '', '```text', result.source.text.slice(0, 600), '```');
  } else {
    lines.push(`- 失败原因：${reasonLine(result)}`);
    if (result.failure) {
      lines.push(`- 出错步骤：${t(`import.step.${result.failure.step}`)}`);
      lines.push(`- 日志详情：${t(result.failure.detailKey, result.failure.detailVars)}`);
    }
    if (result.error) lines.push(`- 异常：${result.error}`);
  }
  return lines.join('\n') + '\n';
}

export function reportMarkdown(results: EntryResult[]): string {
  const passed = results.filter((result) => result.status === 'ok').length;
  const lines = [
    '# 解析自检报告',
    '',
    `- 条目：${results.length} 条`,
    `- 成功：${passed} 条 · 失败：${results.length - passed} 条`,
    `- 表格说明：实际结果写「成功 · 字数 · 节数 · 块数」或「失败」；原因写失败原因，成功时为空。`,
    '',
    '| # | 类型 | 预期 | 实际结果 | 原因 |',
    '|---|---|---|---|---|',
  ];
  for (const result of results) {
    lines.push(
      `| [${result.row.index}](${fileName(result.row)}) | ${result.row.type} | ${result.row.expect} | ${resultLine(result)} | ${reasonLine(result)} |`,
    );
  }
  return lines.join('\n') + '\n';
}

export interface RunSummary {
  dir: string;
  results: EntryResult[];
}

export async function runCheck(
  corpusPath: string,
  options: { outRoot?: string; now?: Date } = {},
): Promise<RunSummary> {
  const absolute = resolve(corpusPath);
  const rows = parseCorpus(readFileSync(absolute, 'utf8'));
  const dir = join(options.outRoot ?? 'artifacts/ingest-check', dateStamp(options.now ?? new Date()));
  mkdirSync(dir, { recursive: true });
  const results: EntryResult[] = [];
  for (const row of rows) {
    const result = await checkEntry(row, dirname(absolute));
    results.push(result);
    writeFileSync(join(dir, fileName(row)), sourceMarkdown(result));
    console.log(`${row.index} ${resultLine(result)}`);
  }
  writeFileSync(join(dir, 'report.md'), reportMarkdown(results));
  return { dir, results };
}

function corpusArgument(argv: string[]): string | null {
  const at = argv.indexOf('--corpus');
  return at >= 0 ? (argv[at + 1] ?? null) : null;
}

async function main(): Promise<void> {
  const corpusPath = corpusArgument(process.argv.slice(2));
  if (!corpusPath) {
    console.error('用法：npm run ingest:check -- --corpus <清单文件>');
    process.exitCode = 1;
    return;
  }
  const summary = await runCheck(corpusPath);
  const passed = summary.results.filter((result) => result.status === 'ok').length;
  console.log(`报告：${join(summary.dir, 'report.md')}`);
  console.log(`成功 ${passed} 条 · 失败 ${summary.results.length - passed} 条`);
  if (summary.results.every((result) => result.status === 'failed')) process.exitCode = 1;
}

const invokedDirectly =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedDirectly) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
