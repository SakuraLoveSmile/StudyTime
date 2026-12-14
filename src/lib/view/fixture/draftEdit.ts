import p1 from './draft-edit.json';
import { t } from '@/copy/zh-CN';
import { dateFromLabel, data as p0 } from './data';
import type { CardView, DraftRow, ImportView, InitialDraftEdit, LessonOpen, LessonView, LogLine, Step } from '../types';

const steps: Step[] = ['fetch', 'read', 'extract', 'classify', 'distill', 'verify', 'lesson'];

function logLine(line: { s: string; k: string; d: string; t: string }): LogLine {
  const step = steps.find((key) => t(`import.step.${key}`) === line.k);
  if (!step || !['ok', 'run', 'warn', 'err'].includes(line.s)) throw new Error(`Unknown fixture log: ${line.k}`);
  return { step, status: line.s as LogLine['status'], detail: line.d, seconds: Number(line.t.slice(0, -1)) };
}

function baseRow(draft: typeof p1.import.drafts[number]): DraftRow {
  return { id: draft.id, q: draft.q, a: draft.a, one: draft.a, pts: [], deep: '', quote: draft.quote, verified: draft.verified };
}

function dialogRow(values: { q: string; one: string; pts: string[]; deep: string; quote: string; verified: boolean }): DraftRow {
  return { id: p1.edit.draftId, q: values.q, a: values.one, one: values.one, pts: values.pts, deep: values.deep, quote: values.quote, verified: values.verified };
}

function importBase(): ImportView {
  return {
    mode: 'link',
    input: { url: p1.import.url, text: '' },
    options: {
      decks: p0.decks.map(({ name }) => ({ id: name, name })),
      deck: p1.import.deck,
      kind: 'auto',
      size: 'standard',
    },
    phase: 'review',
    sourceId: p1.lesson.title,
    log: p1.import.log.map(logLine),
    summary: { kind: 'done', seconds: Number(p1.import.summary.seconds), cost: Number(p1.import.summary.cost) },
  };
}

export function draftEditImportFixture(state: string): ImportView {
  const view = importBase();
  const original = p1.import.drafts.map(baseRow);
  if (state === 'import-review-edited') {
    return {
      ...view,
      drafts: {
        total: p1.import.draftTotal,
        rows: original.map((row) => row.id === p1.edit.draftId
          ? dialogRow(p1.edit.edited)
          : row),
      },
    };
  }
  const edited = state !== 'import-edit-open';
  const values = edited ? p1.edit.edited : p1.edit.draft;
  const quote = state === 'import-edit-editing' ? p1.edit.editingQuote : values.quote;
  const quoteState = state === 'import-edit-invalid' ? 'missing' : state === 'import-edit-editing' ? 'changed' : 'ok';
  const edit: InitialDraftEdit = {
    row: dialogRow({ ...values, quote }),
    quote,
    quoteState,
  };
  return {
    ...view,
    drafts: { total: p1.import.draftTotal, rows: original },
    edit,
  };
}

function cardView(id: keyof typeof p1.cards, sectionIdx: number): CardView {
  const card = p1.cards[id];
  if (!card) throw new Error(`Unknown fixture card: ${id}`);
  const verified = id === 'rdb-aof' ? false : true;
  return {
    id,
    q: card.q,
    one: card.one,
    pts: [...card.pts],
    deep: card.deep,
    followups: [...card.fu],
    status: 'adopted',
    paused: false,
    difficulty: card.diff as CardView['difficulty'],
    level: card.mastery as CardView['level'],
    where: { kind: 'section', n: sectionIdx, title: card.sec },
    quote: {
      before: card.src.before,
      text: card.src.quote,
      after: card.src.after,
      verified,
    },
  };
}

export function draftEditLessonFixture(): { lesson: LessonView; lessonOpen: LessonOpen } {
  const value = p1.lesson;
  const lesson: LessonView = {
    sourceId: value.title,
    deck: value.deck,
    title: value.title,
    origin: value.origin,
    kind: 'web',
    url: p1.import.url,
    material: value.materialType === t('material.qa') ? 'qa' : 'article',
    importedOn: dateFromLabel(value.date),
    view: 'read',
    summary: [value.summary[0], value.summary[1], value.summary[2]],
    mastery: { ...value.mastery },
    sections: value.sections.map((section, index) => ({
      id: section.id,
      title: section.title,
      count: section.count,
      cards: [cardView(section.card as keyof typeof p1.cards, index + 1)],
    })),
  };
  return { lesson, lessonOpen: { cardId: 'rdb-aof', tab: 'pts', source: true } };
}