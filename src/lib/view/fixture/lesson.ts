import type { CardView, LessonOpen, LessonView } from '../types';
import { data, dateFromLabel } from './data';
import { t } from '@/copy/zh-CN';

export function cardFixture(id: string): CardView {
  const card = data.cards[id as keyof typeof data.cards];
  const match = /^第 (\d+) 节「(.+)」$/.exec(card.src.where);
  if (!match) throw new Error(`Unknown fixture location: ${card.src.where}`);
  return {
    id, q: card.q, one: card.one, pts: [...card.pts], deep: card.deep, followups: [...card.fu],
    status: 'adopted',
    paused: false,
    difficulty: card.diff as CardView['difficulty'], level: card.mastery as CardView['level'],
    where: { kind: 'section', n: Number(match[1]), title: match[2] },
    quote: { before: card.src.before, text: card.src.quote, after: card.src.after, verified: true },
  };
}

export function lessonFixture(state: string): { lesson: LessonView; lessonOpen?: LessonOpen } {
  const value = data.lesson;
  const lesson: LessonView = {
    sourceId: value.title, deck: value.deck, title: value.title, origin: value.origin, kind: 'web',
    url: data.import.url, material: value.materialType === t('material.qa') ? 'qa' : 'article',
    importedOn: dateFromLabel(value.date), view: state === 'lesson-cheat' ? 'cheat' : 'read',
    summary: [value.summary[0], value.summary[1], value.summary[2]], mastery: { ...value.mastery },
    sections: value.sections.map(({ card, ...section }) => ({ ...section, cards: [cardFixture(card)] })),
  };
  const tabs = { 'lesson-open': 'one', 'lesson-deep': 'deep', 'lesson-source': 'pts' } as const;
  const tab = tabs[state as keyof typeof tabs];
  return tab ? { lesson, lessonOpen: { cardId: value.sections[0].card, tab, source: state === 'lesson-source' } } : { lesson };
}


import pdfData from './pdf-preview.json';

export const PDF_FIXTURE_SOURCE_ID = pdfData.sourceId;

export const PDF_FIXTURE_STATES = [
  'pdf-entry', 'pdf-browse', 'pdf-invalid', 'pdf-unverified', 'pdf-page1', 'pdf-oob', 'pdf-single',
  'pdf-long', 'pdf-uuidtitle', 'pdf-pathtitle', 'pdf-emptytitle',
  'pdf-ambiguous', 'pdf-context', 'pdf-opposing', 'pdf-combining', 'pdf-mismatch', 'pdf-notarget', 'pdf-crosspage',
] as const;

export function isPdfFixtureState(state: string): boolean {
  return (PDF_FIXTURE_STATES as readonly string[]).includes(state);
}

const PDF_QUOTE_OVERRIDES: Record<string, { page: number; text: string; before: string; after: string }> = {
  'pdf-ambiguous': { page: 1, text: '目标句。', before: '', after: '' },
  'pdf-context': { page: 1, text: '目标句。', before: '前文甲。', after: '后文乙。' },
  'pdf-opposing': { page: 1, text: '目标句。', before: '前文甲。', after: '前文甲。' },
  'pdf-combining': { page: 1, text: 'Caf\u00e9', before: '', after: '' },
  'pdf-mismatch': { page: 1, text: 'aqs 用状态位和等待队列实现独占与共享同步器.', before: '', after: '' },
  'pdf-notarget': { page: 1, text: '不存在于页面中的原句。', before: '', after: '' },
  'pdf-crosspage': { page: 3, text: '对照：同步器只负责协作；具体条件由子类定义。深入理解 JVM · 第 3 章 3.2 线程池的工作流程', before: '', after: '' },
};

function longTitle(): string {
  return (`深入理解 JVM 第 3 章 ${'超长课程标题'.repeat(60)}`).slice(0, 300);
}

function pdfCardFixture(id: string, state: string, first: boolean): CardView {
  const card = pdfData.cards[id as keyof typeof pdfData.cards];
  const page = card.src.page;
  let location: CardView['pdfPageLocation'] = { kind: 'known', page };
  let verified = card.src.verified;
  let wherePage = page;
  let quote = { before: card.src.before, text: card.src.quote, after: card.src.after, verified };
  if (state === 'pdf-browse' && first) location = { kind: 'unknown' };
  if (state === 'pdf-invalid' && first) location = { kind: 'invalid' };
  if (state === 'pdf-unverified' && first) { verified = false; quote = { ...quote, verified: false }; }
  if (state === 'pdf-page1' && first) { location = { kind: 'known', page: 1 }; wherePage = 1; }
  if (state === 'pdf-oob' && first) { location = { kind: 'known', page: 99 }; wherePage = 99; }
  if (state === 'pdf-single' && first) { location = { kind: 'known', page: 1 }; wherePage = 1; }
  if (state === 'pdf-long' && first) {
    quote = {
      before: '用于验证长段落换行的前文内容。'.repeat(4),
      text: '这是一段用于验证长段落排版的引用内容，确保在窄屏和宽屏下都能正常换行而不溢出容器。'.repeat(4),
      after: '',
      verified: true,
    };
    location = { kind: 'known', page: 3 };
  }
  if (state === 'pdf-uuidtitle' && first) { quote = { ...quote }; }
  const override = first ? PDF_QUOTE_OVERRIDES[state] : undefined;
  if (override) {
    location = { kind: 'known', page: override.page };
    wherePage = override.page;
    quote = { before: override.before, text: override.text, after: override.after, verified: true };
  }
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
    where: { kind: 'page', page: wherePage },
    pdfPageLocation: location,
    quote,
  };
}

export function pdfLessonFixture(state: string): { lesson: LessonView; lessonOpen?: LessonOpen } {
  const value = pdfData.lesson;
  const lesson: LessonView = {
    sourceId: pdfData.sourceId,
    deck: value.deck,
    title: state === 'pdf-long' ? longTitle()
      : state === 'pdf-uuidtitle' ? '59dd2586-2d71-48e6-9355-d8cd017e2777.pdf'
        : state === 'pdf-pathtitle' ? '/Users/demo/notes/深入理解 JVM 第 3 章.pdf'
          : state === 'pdf-emptytitle' ? '   '
            : value.title,
    origin: value.origin,
    kind: 'pdf',
    material: value.materialType === t('material.qa') ? 'qa' : 'article',
    importedOn: dateFromLabel(value.date),
    view: 'read',
    summary: [value.summary[0], value.summary[1], value.summary[2]],
    mastery: { ...value.mastery },
    sections: value.sections.map(({ card, ...section }) => ({
      ...section,
      cards: section.cards.map((id) => pdfCardFixture(id, state, id === card)),
    })),
  };
  return {
    lesson,
    lessonOpen: { cardId: value.sections[0].card, tab: 'one', source: true },
  };
}
