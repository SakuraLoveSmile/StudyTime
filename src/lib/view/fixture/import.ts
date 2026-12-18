import { t } from '@/copy/zh-CN';
import type { ImportView, LogLine, Step } from '../types';
import { data } from './data';

const steps: Step[] = ['fetch', 'read', 'extract', 'classify', 'distill', 'verify', 'lesson'];
function logLine(line: typeof data.import.log[number]): LogLine {
  const step = steps.find(key => t(`import.step.${key}`) === line.k);
  const { s: status, t: time, d: detail } = line;
  if (!step || (status !== 'ok' && status !== 'run' && status !== 'warn' && status !== 'err')) {
    throw new Error(`Unknown fixture log entry: ${line.k} / ${status}`);
  }
  return { step, status, detail, ...(time ? { seconds: Number(time.slice(0, -1)) } : {}) };
}

export function importFixture(state: string): ImportView {
  const input = data.import;
  const view: ImportView = {
    mode: state === 'import-pdf' ? 'pdf' : state === 'import-text' ? 'text' : 'link',
    phase: 'idle', input: { url: input.url, text: '' },
    options: { decks: data.decks.map(({ name }) => ({ id: name, name })), deck: input.deck, kind: 'auto', size: 'standard' },
    log: [],
  };
  const sourceId = data.lesson.title;
  switch (state) {
    case 'import-running':
      return { ...view, sourceId, phase: 'running', log: [...input.log.slice(0, 3), input.runningLine].map(logLine) };
    case 'import-review':
      return { ...view, sourceId, phase: 'review', log: input.log.map(logLine),
        summary: { kind: 'done', seconds: Number(input.summary.seconds), cost: Number(input.summary.cost) },
        drafts: { total: input.draftTotal, rows: input.drafts.map((row, i) => ({ ...row, id: `draft-${i + 1}` }))
          .sort((a, b) => Number(a.verified) - Number(b.verified)) },
      };
    case 'import-error':
      return { ...view, sourceId, phase: 'error', log: [logLine(input.errorLine)], summary: { kind: 'stopped' }, error: { reason: 'login' },
        ...(input.browserAction ? { browserAction: true } : {}) };
    default:
      return view;
  }
}
