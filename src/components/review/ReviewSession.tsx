'use client';

import { useEffect } from 'react';
import { ratings, stepCanUndo } from '@/lib/derive/review';
import { ReviewScreen } from './ReviewScreen';
import type { FollowupActionResult } from '@/lib/followup/types';
import type { ChangedAt } from './half-second';
import { useReviewSession, type ReviewSessionProps } from './useReviewSession';

type InteractionProps = Omit<ReturnType<typeof useReviewSession>, 'onType'> & {
  onType?: (text: string) => void;
  onGenerateFollowup?: (sourceId: string, cardId: string, question: string) => Promise<FollowupActionResult>;
  onMark?: () => void;
  onUndo?: () => void;
  onMore?: () => void;
  onHandled?: (cardId: string, due: number | null) => void;
  onMoved?: () => void;
  onSay?: (text: string) => void;
  changedAt?: ChangedAt;
  columnRef?: React.RefObject<HTMLDivElement | null>;
  listKey?: string;
};

export function ReviewSession(props: ReviewSessionProps & {
  onGenerateFollowup?: (sourceId: string, cardId: string, question: string) => Promise<FollowupActionResult>;
}) {
  const { onGenerateFollowup, ...sessionProps } = props;
  const session = useReviewSession(sessionProps);
  return <ReviewInteraction {...session} onGenerateFollowup={onGenerateFollowup} />;
}

/** Shared screen and keyboard interaction for fixture and persisted sessions. */
export function ReviewInteraction({ onGenerateFollowup, ...session }: InteractionProps) {
  const { view, onReveal, onRate, onUndo } = session;
  useEffect(() => {
    function handleKey(event: KeyboardEvent) {
      if (event.defaultPrevented || event.repeat || event.isComposing || event.keyCode === 229) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.isContentEditable || target.closest('input, textarea, select'))) return;
      if (document.querySelector('[role="dialog"], [role="menu"]')) return;
      if (event.metaKey || event.ctrlKey) {
        if (event.altKey || event.shiftKey || (event.metaKey && event.ctrlKey)) return;
        if (event.key.toLowerCase() === 'z' && view.step && stepCanUndo(view.step) && onUndo) {
          event.preventDefault();
          onUndo();
        }
        return;
      }
      if (event.altKey || event.shiftKey) return;
      if (event.key === ' ') {
        if (target instanceof HTMLButtonElement || target?.closest('button')) return;
        if (view.phase === 'question') {
          event.preventDefault();
          onReveal();
        }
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
  }, [view, onReveal, onRate, onUndo]);
  return <ReviewScreen {...session} onGenerateFollowup={onGenerateFollowup} />;
}
