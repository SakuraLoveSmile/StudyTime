import { expect, it } from 'vitest';
import { fixtureView } from '@/lib/view/fixture';
import type { FailReason } from '@/lib/view/types';
import { t } from '@/copy/zh-CN';
import { adoptCount, draftRows, errorHelp, logLines, runButton, summaryText, type ImportInput } from './import';

const view = fixtureView('import-review').import!;
const input: ImportInput = { mode: 'link', url: view.input.url, text: '' };

it('B-05 validates absolute HTTP URLs, PDF files and 200 non-whitespace characters', () => {
  for (const url of ['', '/path', 'example.dev', 'ftp://example.dev', 'https://', 'https:relative']) {
    expect(runButton(view, false, { ...input, url }).disabled).toBe(true);
  }
  for (const url of ['http://example.dev', 'https://example.dev/a']) {
    expect(runButton(view, false, { ...input, url }).disabled).toBe(false);
  }
  const pdf = { ...input, mode: 'pdf' as const };
  expect(runButton(view, true, pdf).disabled).toBe(true);
  expect(runButton(view, true, { ...pdf, file: new File([], 'a.pdf', { type: 'application/pdf' }) }).disabled).toBe(false);
  for (const n of [199, 200]) {
    expect(runButton(view, false, { ...input, mode: 'text', text: '语 \n'.repeat(n) }).disabled).toBe(n < 200);
  }
});

it('S-10 S-13 S-14 S-15 shows the run label for the source and phase', () => {
  expect(runButton(view, true, input).key).toBe('import.run.again');
  expect(runButton({ ...view, phase: 'error' }, true, input).key).toBe('import.run.again');
  expect(runButton(view, false, input).key).toBe('import.run');
  expect(runButton({ ...view, phase: 'idle' }, true, input).key).toBe('import.run');
  expect(runButton({ ...view, phase: 'running' }, true, input)).toEqual({ key: 'import.run.busy', busy: true, disabled: true });
});

it('S-13 S-14 S-15 derives step glyphs, elapsed time and finished/stopped summaries', () => {
  const running = fixtureView('import-running').import!;
  const failed = fixtureView('import-error').import!;
  expect(logLines(running).at(-1)).toMatchObject({ glyph: '⟳', time: undefined });
  expect(logLines(view).map(row => row.glyph)).toEqual(['✓', '✓', '✓', '✓', '!', '✓']);
  expect(logLines(failed)[0]).toMatchObject({ glyph: '✗', time: '1.4s' });
  expect(summaryText(running)).toBeUndefined();
  expect(summaryText(failed)).toBe(t('import.log.stopped'));
  expect(summaryText(view)).toBe(t('import.log.done', { seconds: '46.8', cost: '0.31' }));
});

it('S-14 B-08 sorts unverified drafts first stably and subtracts unchecked rows from the fixture total', () => {
  const rows = view.drafts!.rows;
  const mixed = [rows[2], rows[0], rows[3], rows[1]];
  const result = draftRows({ ...view, drafts: { total: 34, rows: mixed } });
  expect(result.map(row => row.id)).toEqual([rows[0].id, rows[2].id, rows[3].id, rows[1].id]);
  expect(result[0].quotePrefix).toBe(t('import.drafts.quote.missing'));
  expect(result[1].quotePrefix).toBe(t('import.drafts.quote'));
  expect(adoptCount(34, rows, new Set(rows.filter(row => row.verified).map(row => row.id)))).toBe(33);
  expect(adoptCount(rows.length, rows, new Set())).toBe(0);
  expect(draftRows({ ...view, drafts: undefined })).toEqual([]);
});

it('B-12 limits switching to text to the applicable link failures', () => {
  const reasons: FailReason[] = ['login', 'unreachable', 'thin', 'noKey', 'tooLarge', 'scanned', 'api', 'empty', 'unexpected'];
  for (const reason of reasons) {
    expect(errorHelp(reason, 'link')).toEqual({ text: t(`import.error.${reason}`), showSwitch: ['login', 'unreachable', 'thin'].includes(reason) });
    expect(errorHelp(reason, 'text').showSwitch).toBe(false);
    expect(errorHelp(reason, 'pdf').showSwitch).toBe(false);
  }
});
