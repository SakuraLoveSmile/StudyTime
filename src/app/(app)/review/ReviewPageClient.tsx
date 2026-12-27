'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { ReviewInteraction } from '@/components/review/ReviewSession';
import { bootstrapReviewSession, rateReviewSession, reconcileReviewSession } from '@/app/actions/review';
import type { Rating } from '@/lib/derive/review';
import type { FollowupChipView } from '@/lib/followup/types';
import type { ReviewView } from '@/lib/view/types';
import { previewIntervals } from '@/lib/srs/scheduler';
import { initializeReviewBrowser } from '@/lib/srs/review-browser-client';
import { t } from '@/copy/zh-CN';
import type { ReviewPageSnapshot, ReviewSessionSnapshot, ReviewStep } from '@/lib/srs/review-session-types';

type ReconcileReason = 'routine' | 'history';

interface Props {
  initial: ReviewPageSnapshot;
  rateAction?: (step: ReviewStep, rating: Rating) => Promise<ReviewSessionSnapshot>;
  readAction?: () => Promise<ReviewPageSnapshot>;
  initializeAction?: () => Promise<ReviewSessionSnapshot>;
}

function sameStep(before: ReviewPageSnapshot, after: ReviewPageSnapshot) {
  if (before.phase === 'boot') {
    return (after.phase === 'active' || after.phase === 'boot') && before.card.id === after.card.id;
  }
  if (before.phase !== 'active' || after.phase !== 'active') return false;
  return before.step.sessionId === after.step.sessionId &&
    before.step.revision === after.step.revision &&
    before.step.cardId === after.step.cardId;
}

function initialize() {
  return initializeReviewBrowser(bootstrapReviewSession);
}

export function ReviewPageClient({
  initial,
  rateAction = rateReviewSession,
  readAction = reconcileReviewSession,
  initializeAction = initialize,
}: Props) {
  const pathname = usePathname();
  const [current, setCurrent] = useState(initial);
  const currentRef = useRef(initial);
  const [typed, setTyped] = useState('');
  const [bootstrapFailed, setBootstrapFailed] = useState(false);
  const [intervals, setIntervals] = useState<ReviewView['intervals']>();
  const pending = useRef(false);
  const activeRoute = useRef(false);
  const wasOnReview = useRef(false);
  const isReturningToReview = useRef(false);
  const refreshAfterRating = useRef<ReconcileReason | null>(null);
  const readGeneration = useRef(0);
  const bootstrapPending = useRef<Promise<ReviewSessionSnapshot> | null>(null);
  const revealAfterBoot = useRef<string | null>(null);

  const clearUnsubmittedAnswer = useCallback(() => {
    revealAfterBoot.current = null;
    setTyped('');
    setIntervals(undefined);
  }, []);

  const applySnapshot = useCallback((next: ReviewPageSnapshot, keepSameStepDraft: boolean) => {
    const unchanged = keepSameStepDraft && sameStep(currentRef.current, next);
    if (!unchanged) clearUnsubmittedAnswer();
    if (unchanged && next.phase === 'active' && revealAfterBoot.current === next.card.id) {
      setIntervals(previewIntervals(next.fields, new Date(), { maxIntervalDays: next.maxIntervalDays }));
    }
    if (next.phase !== 'boot') revealAfterBoot.current = null;
    currentRef.current = next;
    setCurrent(next);
  }, [clearUnsubmittedAnswer]);

  const reconcile = useCallback(async (reason: ReconcileReason = 'routine') => {
    if (!activeRoute.current) return;
    if (pending.current) {
      if (reason === 'history' || refreshAfterRating.current === null) refreshAfterRating.current = reason;
      return;
    }
    const generation = ++readGeneration.current;
    let needsBootstrap = currentRef.current.phase === 'boot';
    try {
      let next = await readAction();
      if (generation !== readGeneration.current || !activeRoute.current || pending.current) return;
      if (next.phase === 'boot') {
        needsBootstrap = true;
        applySnapshot(next, true);
        bootstrapPending.current ??= initializeAction().finally(() => { bootstrapPending.current = null; });
        await bootstrapPending.current;
        if (generation !== readGeneration.current || !activeRoute.current || pending.current) return;
        // Check the cookie made it back before enabling even the first score.
        // A second tab may already have advanced the persisted round meanwhile.
        next = await readAction();
        if (next.phase === 'boot') throw new Error('review browser cookie not stored');
      }
      if (generation === readGeneration.current && activeRoute.current && !pending.current) {
        setBootstrapFailed(false);
        applySnapshot(next, true);
      }
    } catch {
      // A read failure must not erase a draft or move the cursor.
      if (needsBootstrap && generation === readGeneration.current && activeRoute.current) {
        setBootstrapFailed(true);
      }
    }
  }, [applySnapshot, initializeAction, readAction]);

  useEffect(() => {
    if (pathname !== '/review') {
      if (wasOnReview.current) isReturningToReview.current = true;
      return;
    }
    wasOnReview.current = true;
    activeRoute.current = true;
    // Next history can restore a cached RSC payload, and a browser can restore
    // the whole previous document without contacting its server.
    let mounted = true;
    queueMicrotask(() => {
      if (!mounted) return;
      const returning = isReturningToReview.current;
      if (returning) {
        isReturningToReview.current = false;
        clearUnsubmittedAnswer();
      }
      void reconcile(returning ? 'history' : 'routine');
    });
    function handlePageShow(event: PageTransitionEvent) {
      if (!event.persisted) return;
      // The browser remembers the old document, not just the review cursor.
      // Do not resurrect an answer draft or reveal state from that document.
      clearUnsubmittedAnswer();
      void reconcile('history');
    }
    window.addEventListener('pageshow', handlePageShow);
    return () => {
      mounted = false;
      activeRoute.current = false;
      readGeneration.current += 1;
      window.removeEventListener('pageshow', handlePageShow);
    };
  }, [clearUnsubmittedAnswer, pathname, reconcile]);

  function reveal() {
    if (current.phase === 'boot') {
      revealAfterBoot.current = current.card.id;
      void reconcile();
      return;
    }
    if (current.phase !== 'active' || intervals) return;
    setIntervals(previewIntervals(current.fields, new Date(), { maxIntervalDays: current.maxIntervalDays }));
  }

  async function rate(rating: Rating) {
    if (current.phase !== 'active' || !intervals || pending.current) return;
    pending.current = true;
    readGeneration.current += 1;
    let needsQueuedRead = true;
    try {
      const next = await rateAction(current.step, rating);
      applySnapshot(next, false);
      needsQueuedRead = next.phase === 'active';
    } catch {
      // Retry exactly this step: the server reconciles a write whose response was lost.
    } finally {
      pending.current = false;
      const queued = refreshAfterRating.current;
      refreshAfterRating.current = null;
      if (queued && (needsQueuedRead || queued === 'history')) {
        // A real return to the page is a reopen, even if the old response
        // completed its round. A routine read never skips the done screen.
        void reconcile(queued);
      }
    }
  }

  function updateFollowup(cardId: string, index: number, chip: FollowupChipView) {
    setCurrent(previous => {
      if (previous.phase !== 'active' || previous.card.id !== cardId) return previous;
      const card = previous.card;
      return { ...previous, card: {
        ...card,
        followupStates: card.followups.map((_, at) => at === index
          ? chip
          : card.followupStates?.[at] ?? { state: 'idle' }),
      } };
    });
  }

  const view: ReviewView = current.phase === 'active' || current.phase === 'boot'
    ? { phase: intervals ? 'answer' : 'question', card: current.card,
        index: current.index, total: current.total, typed, intervals }
    : current;

  return <>
    <ReviewInteraction view={view} onType={setTyped} onReveal={reveal} onRate={rate}
      onFollowupStateChange={updateFollowup} />
    {bootstrapFailed && <p role="status">{t('card.resume.failed')}</p>}
  </>;
}
