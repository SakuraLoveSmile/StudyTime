'use client';

import { useState } from 'react';
import { ReviewSession } from '@/components/review/ReviewSession';
import type { Rating } from '@/lib/derive/review';
import type { ReviewCard } from '@/lib/view/types';
import { rate } from '@/app/actions/review';
import { applyRating, previewIntervals, type SrsCardFields } from '@/lib/srs/scheduler';
import type { MaxIntervalDays } from '@/lib/settings/schema';

interface Props {
  queue: ReviewCard[];
  nextDue: number;
  srs: Record<string, SrsCardFields>;
  maxIntervalDays?: MaxIntervalDays;
  /** Tests inject a fake action; the page uses the server action. */
  rateAction?: (cardId: string, rating: Rating) => Promise<{ dueTomorrow: number }>;
}

export function updateSrsFields(
  fields: Record<string, SrsCardFields>,
  cardId: string,
  rating: Rating,
  now: Date,
  maxIntervalDays?: MaxIntervalDays,
): Record<string, SrsCardFields> {
  const current = fields[cardId];
  if (!current) return fields;
  const applied = applyRating(current, rating, now, { maxIntervalDays });
  return { ...fields, [cardId]: { ...current, ...applied.card } };
}

export function ReviewPageClient({ queue, nextDue, srs, maxIntervalDays, rateAction = rate }: Props) {
  const [fields, setFields] = useState(srs);

  async function submit(cardId: string, rating: Rating) {
    const result = await rateAction(cardId, rating);
    setFields((current) => updateSrsFields(current, cardId, rating, new Date(), maxIntervalDays));
    return result;
  }

  return <ReviewSession
    queue={queue}
    nextDue={nextDue}
    preview={(cardId, now) => previewIntervals(fields[cardId]!, now, { maxIntervalDays })}
    rate={submit}
  />;
}