import type { ReviewView } from '../types';
import { data } from './data';
import { cardFixture } from './lesson';

function interval(label: string): number {
  const match = /^(\d+) (分钟|天)$/.exec(label);
  if (!match) throw new Error(`Unknown fixture interval: ${label}`);
  return Number(match[1]) * (match[2] === '天' ? 86_400_000 : 60_000);
}

export function reviewFixture(state: string): ReviewView {
  const value = data.review;
  if (state === 'review-done') return { phase: 'done', done: { ...value.done } };
  if (state === 'review-empty') return { phase: 'empty', nextDue: value.nextDue };
  const raw = data.cards[value.card as keyof typeof data.cards];
  const question: ReviewView = {
    phase: 'question', index: value.index, total: value.total,
    card: { ...cardFixture(value.card), sourceId: data.lesson.title, deck: raw.deck, section: raw.sec, sourceTitle: data.lesson.title },
  };
  if (state === 'review-question') return question;
  const [again, hard, good, easy] = value.intervals.map(interval);
  return { ...question, phase: 'answer', typed: value.mine, intervals: [again, hard, good, easy] };
}
