'use client';

import { useRef, useState } from 'react';
import type { Intervals, Rating } from '@/lib/derive/review';
import type { FollowupChipView } from '@/lib/followup/types';
import type { ReviewCard, ReviewView } from '@/lib/view/types';

export interface ReviewSessionProps {
  queue: ReviewCard[];
  preview(cardId: string, now: Date): Intervals;
  rate(cardId: string, rating: Rating): Promise<{ dueTomorrow: number }>;
  nextDue: number;
}

export function useReviewSession({ queue, preview, rate, nextDue }: ReviewSessionProps) {
  const [cards, setCards] = useState(() => [...queue]);
  const [position, setPosition] = useState(0);
  const [typed, setTyped] = useState('');
  const [intervals, setIntervals] = useState<Intervals>();
  const [done, setDone] = useState<ReviewView['done']>();
  const firstRatings = useRef(new Map<string, Rating>());
  const submittedPosition = useRef<number | null>(null);
  const card = cards[position];

  function reveal() {
    if (card && !intervals) setIntervals(preview(card.id, new Date()));
  }

  async function submitRating(rating: Rating) {
    if (!card || !intervals || submittedPosition.current === position) return;
    submittedPosition.current = position;
    let dueTomorrow: number;
    try {
      ({ dueTomorrow } = await rate(card.id, rating));
    } catch {
      // Allow the same answer to be retried after a rejected write.
      submittedPosition.current = null;
      return;
    }

    const first = !firstRatings.current.has(card.id);
    if (first) firstRatings.current.set(card.id, rating);
    if (first && rating === 1) {
      setCards([...cards, card]);
    } else if (position + 1 === cards.length) {
      setDone({
        count: firstRatings.current.size,
        good: [...firstRatings.current.values()].filter(value => value >= 3).length,
        tomorrow: dueTomorrow,
      });
    }
    setPosition(position + 1);
    setIntervals(undefined);
    setTyped('');
  }

  function updateFollowup(cardId: string, index: number, chip: FollowupChipView) {
    setCards(previous => previous.map(item => item.id !== cardId ? item : {
      ...item,
      followupStates: item.followups.map((_, at) => at === index ? chip : item.followupStates?.[at] ?? { state: 'idle' }),
    }));
  }

  let view: ReviewView;
  if (done) view = { phase: 'done', done };
  else if (!card) view = { phase: 'empty', nextDue };
  else view = { phase: intervals ? 'answer' : 'question', index: position + 1, total: cards.length, card, typed, intervals };
  return { view, onType: setTyped, onReveal: reveal, onRate: submitRating, onFollowupStateChange: updateFollowup };
}
