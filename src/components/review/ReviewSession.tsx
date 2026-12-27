'use client';

import { useEffect } from 'react';
import { ratings } from '@/lib/derive/review';
import { ReviewScreen } from './ReviewScreen';
import type { FollowupActionResult } from '@/lib/followup/types';
import { useReviewSession, type ReviewSessionProps } from './useReviewSession';

export function ReviewSession(props: ReviewSessionProps & {
  onGenerateFollowup?: (sourceId: string, cardId: string, question: string) => Promise<FollowupActionResult>;
}) {
  const { onGenerateFollowup, ...sessionProps } = props;
  const session = useReviewSession(sessionProps);
  return <ReviewInteraction {...session} onGenerateFollowup={onGenerateFollowup} />;
}

/** Shared screen and keyboard interaction for fixture and persisted sessions. */
export function ReviewInteraction({ onGenerateFollowup, ...session }: ReturnType<typeof useReviewSession> & {
  onGenerateFollowup?: (sourceId: string, cardId: string, question: string) => Promise<FollowupActionResult>;
}) {
  const { view, onReveal, onRate } = session;
  useEffect(() => {
    function handleKey(event: KeyboardEvent) {
      if (event.defaultPrevented || event.repeat || event.isComposing || event.keyCode === 229 ||
          event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable || target.closest('input, textarea, select'))) return;
      if (event.key === ' ' && view.phase === 'question') {
        event.preventDefault();
        onReveal();
      } else if (view.phase === 'answer') {
        const rating = ratings.find(value => String(value) === event.key);
        if (rating !== undefined) {
          event.preventDefault();
          void onRate(rating);
        }
      }
    }
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [view.phase, onReveal, onRate]);
  return <ReviewScreen {...session} onGenerateFollowup={onGenerateFollowup} />;
}
