import { t } from '@/copy/zh-CN';
import { monthDay } from '@/lib/format/date';
import { formatInt } from '@/lib/format/number';
import type { CardView, LessonView, MasteryLevel, Where } from '@/lib/view/types';

const MAX_CONTEXT = 60;
const SENTENCE_END = new Set(['。', '！', '？', '.', '!', '?']);

export function lessonCrumb(view: LessonView): string {
  return t('lesson.crumb', { deck: view.deck });
}

// SPEC §5.12: web origin without scheme, www., query, hash and trailing slash;
// a PDF shows its file name; pasted text shows lesson.origin.text.
export function sourceOrigin(view: LessonView): string {
  if (view.kind === 'text') return t('lesson.origin.text');
  if (view.kind === 'pdf') return view.origin;
  const raw = view.url ?? view.origin;
  try {
    const url = new URL(raw);
    return `${url.host.replace(/^www\./i, '')}${url.pathname.replace(/\/+$/, '')}`;
  } catch {
    return raw.replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/[?#].*$/, '').replace(/\/+$/, '');
  }
}

export function lessonSource(view: LessonView, now = new Date()): string {
  return t('lesson.source', {
    origin: sourceOrigin(view),
    type: t(`material.${view.material}`),
    date: monthDay(view.importedOn, now),
  });
}

export function whereText(where: Where): string {
  return where.kind === 'section'
    ? t('source.where.section', { n: formatInt(where.n), title: where.title })
    : t('source.where.page', { page: formatInt(where.page) });
}

export function difficultyDots(difficulty: CardView['difficulty']): string {
  return '●'.repeat(difficulty) + '○'.repeat(3 - difficulty);
}

export function masteryText(level: MasteryLevel): string {
  return t(`mastery.${level}`);
}

export function masteryRow(mastery: LessonView['mastery']) {
  return {
    items: [
      { level: 2 as const, text: t('lesson.mastery.mastered', { count: formatInt(mastery.mastered) }) },
      { level: 1 as const, text: t('lesson.mastery.learning', { count: formatInt(mastery.learning) }) },
      { level: 0 as const, text: t('lesson.mastery.new', { count: formatInt(mastery.new) }) },
    ],
    total: t('lesson.mastery.total', { count: formatInt(mastery.total) }),
  };
}

export function tocRows(sections: LessonView['sections']) {
  return sections.map(section => ({ id: section.id, title: section.title, count: formatInt(section.count) }));
}

export function cheatRows(sections: LessonView['sections']) {
  return sections.flatMap(section => section.cards.map((card, i) => ({
    id: card.id, anchor: i === 0 ? section.id : undefined, q: card.q, one: card.one,
  })));
}

function lastWindow(text: string): string[] {
  const characters = Array.from(text);
  return characters.slice(Math.max(0, characters.length - MAX_CONTEXT));
}

// Up to 60 characters before the quote, starting after the last sentence end inside the window.
function contextBefore(text: string): string {
  const window = lastWindow(text);
  let start = 0;
  window.forEach((character, index) => {
    if (SENTENCE_END.has(character)) start = index + 1;
  });
  return window.slice(start).join('');
}

// Up to 60 characters after the quote, ending at the first sentence end inside the window.
function contextAfter(text: string): string {
  const window = Array.from(text).slice(0, MAX_CONTEXT);
  const end = window.findIndex(character => SENTENCE_END.has(character));
  return (end < 0 ? window : window.slice(0, end + 1)).join('');
}

export function quoteParts(card: CardView) {
  return {
    verified: card.quote.verified,
    before: card.quote.verified ? contextBefore(card.quote.before) : '',
    text: card.quote.text,
    after: card.quote.verified ? contextAfter(card.quote.after) : '',
  };
}

export function quoteMeta(card: CardView): string {
  return t(card.quote.verified ? 'lesson.orig.meta' : 'lesson.orig.meta.unverified', {
    where: whereText(card.where),
  });
}

export function sourceButtonText(card: CardView, open: boolean): string {
  return open ? t('lesson.source.close') : t('lesson.source.open', { where: whereText(card.where) });
}

export interface QuoteLink { href: string; label: string }

// SPEC §5.13, first match: text source → absent; PDF → /files/<id>.pdf#page=N;
// web verified → text fragment; web unverified → the plain source URL.
export function quoteLink(view: LessonView, card: CardView): QuoteLink | undefined {
  if (view.kind === 'text') return undefined;
  if (view.kind === 'pdf') {
    const page = card.where.kind === 'page' ? card.where.page : 1;
    return {
      href: `/files/${encodeURIComponent(view.sourceId)}.pdf#page=${page}`,
      label: t('lesson.orig.pdf', { page }),
    };
  }
  if (!view.url || !/^https?:\/\//i.test(view.url)) return undefined;
  if (!card.quote.verified) return { href: view.url, label: t('lesson.orig.web') };
  const fragment = encodeURIComponent(card.quote.text).replaceAll('-', '%2D');
  return { href: `${view.url.split('#')[0]}#:~:text=${fragment}`, label: t('lesson.orig.web') };
}
