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
