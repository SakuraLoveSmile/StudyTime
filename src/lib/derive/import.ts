import type { DraftRow, FailReason, ImportMode, ImportView, LogLine } from '@/lib/view/types';
import { t, type CopyKey } from '@/copy/zh-CN';
import { formatSeconds } from '@/lib/format/duration';

export interface ImportInput {
  mode: ImportMode;
  url: string;
  text: string;
  file?: File;
}

export type ImportOptions = Pick<ImportView['options'], 'deck' | 'kind' | 'size'>;

function validInput(input: ImportInput): boolean {
  if (input.mode === 'pdf') return input.file?.type === 'application/pdf';
  if (input.mode === 'text') return Array.from(input.text.replace(/\s/gu, '')).length >= 200;
  const url = input.url.trim();
  return /^https?:\/\//i.test(url) && URL.canParse(url);
}

export function runButton(view: ImportView, formMatchesSource: boolean, input: ImportInput) {
  const busy = view.phase === 'running';
  let key: CopyKey = 'import.run';
  if (busy) key = 'import.run.busy';
  else if (formMatchesSource && (view.phase === 'review' || view.phase === 'error')) key = 'import.run.again';
  return { key, busy, disabled: busy || !validInput(input) };
}

const glyphs: Record<LogLine['status'], string> = { ok: '✓', run: '⟳', warn: '!', err: '✗' };

export function logLines(view: ImportView) {
  return view.log.map(line => ({
    step: line.step,
    status: line.status,
    glyph: glyphs[line.status],
    name: t(`import.step.${line.step}`),
    detail: line.detail,
    time: line.seconds === undefined ? undefined : formatSeconds(line.seconds),
    browserFailed: line.browserFailed === true,
  }));
}

export function summaryText(view: ImportView) {
  if (!view.summary) return undefined;
  if (view.summary.kind === 'stopped') return t('import.log.stopped');
  return t('import.log.done', {
    seconds: view.summary.seconds.toFixed(1),
    cost: view.summary.cost.toFixed(2),
  });
}

export function draftRows(view: ImportView) {
  return (view.drafts?.rows ?? [])
    .toSorted((a, b) => Number(a.verified) - Number(b.verified))
    .map(row => ({
      ...row,
      quotePrefix: t(row.verified ? 'import.drafts.quote' : 'import.drafts.quote.missing'),
    }));
}

export function adoptCount(total: number, rows: DraftRow[], checked: ReadonlySet<string>) {
  return total - rows.filter(row => !checked.has(row.id)).length;
}

export function errorHelp(reason: FailReason, mode: ImportMode) {
  return {
    text: t(`import.error.${reason}`),
    showSwitch: mode === 'link' && (reason === 'login' || reason === 'unreachable' || reason === 'thin'),
  };
}
