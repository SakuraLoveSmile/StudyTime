'use client';

import type { MarkedListInitial, ReviewCard } from '@/lib/view/types';

interface Props {
  place: 'part' | 'page';
  cards: ReviewCard[];
  initial?: MarkedListInitial;
  onMoved?: () => void;
  onSay?: (text: string) => void;
  onHandled?: (cardId: string, due: number | null) => void;
}

/** Filled in the following commit; review cards/list states come with it. */
export function MarkedList(_props: Props) {
  return null;
}
