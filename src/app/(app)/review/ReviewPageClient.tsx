'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import styles from '@/components/review/ReviewScreen.module.css';
import { ReviewInteraction } from '@/components/review/ReviewSession';
import { markChanged, resetChanged } from '@/components/review/half-second';
import { useDue, useSetDue } from '@/components/shell/DueSlot';
import {
  bootstrapReviewSession,
  markReviewSession,
  rateReviewSession,
  reconcileReviewSession,
  undoReviewSession,
} from '@/app/actions/review';
import type { Rating } from '@/lib/derive/review';
import { stepText } from '@/lib/derive/review';
import type { FollowupChipView } from '@/lib/followup/types';
import type { ReviewStepView, ReviewView } from '@/lib/view/types';
import { previewIntervals } from '@/lib/srs/scheduler';
import { initializeReviewBrowser } from '@/lib/srs/review-browser-client';
import { t } from '@/copy/zh-CN';
import type {
  LastStep,
  ReviewPageSnapshot,
  ReviewSessionSnapshot,
  ReviewStep,
  ReviewUndoTarget,
} from '@/lib/srs/review-session-types';

type ReconcileReason = 'routine' | 'history';
type FocusKind = 'q' | 'done' | 'empty';

interface Props {
  initial: ReviewPageSnapshot;
  rateAction?: (step: ReviewStep, rating: Rating) => Promise<ReviewSessionSnapshot>;
  markAction?: (step: ReviewStep) => Promise<ReviewSessionSnapshot>;
  undoAction?: (target: ReviewUndoTarget) => Promise<{ outcome: 'undone' | 'refused' | 'refused-day'; snapshot: ReviewSessionSnapshot }>;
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

function isEnd(snapshot: ReviewPageSnapshot): boolean {
  return snapshot.phase === 'done' || snapshot.phase === 'empty';
}

function stepAnnouncement(
  main: Pick<ReviewStepView, 'state' | 'rating'>,
  last: LastStep | null | undefined,
  end: boolean,
): string {
  const text = stepText(main, end);
  if (!last) return text;
  const lastView: ReviewStepView = last.kind === 'rated'
    ? { state: 'rated', rating: last.rating }
    : { state: 'marked' };
  return `${text} ${stepText(lastView, end)}`;
}

function lastStepView(last: LastStep | null): ReviewStepView | undefined {
  if (!last) return undefined;
  return last.kind === 'rated'
    ? { state: 'rated', rating: last.rating }
    : { state: 'marked' };
}

function displayStep(pageStep: ReviewStepView | null, snapshot: ReviewPageSnapshot, hiddenLast: string | null): ReviewStepView | undefined {
  const serverLast = snapshot.last && snapshot.last.id !== hiddenLast ? snapshot.last : null;
  if (pageStep) {
    const attach = pageStep.state === 'mark-failed' || pageStep.state === 'mark-stale' ||
      pageStep.state === 'refused' || pageStep.state === 'refused-day';
    if (attach && serverLast) {
      return {
        ...pageStep,
        last: serverLast.kind === 'rated' ? { state: 'rated', rating: serverLast.rating } : { state: 'marked' },
      };
    }
    return pageStep;
  }
  return lastStepView(serverLast);
}

export function ReviewPageClient({
  initial,
  rateAction = rateReviewSession,
  markAction = markReviewSession,
  undoAction = undoReviewSession,
  readAction = reconcileReviewSession,
  initializeAction = initialize,
}: Props) {
  const pathname = usePathname();
  const setDue = useSetDue();
  const dueShown = useDue();
  const [current, setCurrent] = useState<ReviewPageSnapshot>(initial);
  const currentRef = useRef(initial);
  const [inputs, setInputs] = useState<Map<string, string>>(() => new Map());
  const inputsRef = useRef<Map<string, string>>(new Map());
  const lastTypedRef = useRef<{ cardId: string; text: string } | null>(null);
  const roundSessionRef = useRef<string | null>(initial.phase === 'active' ? initial.step.sessionId : null);
  const [pageStep, setPageStep] = useState<ReviewStepView | null>(null);
  const [hiddenLast, setHiddenLast] = useState<string | null>(null);
  const [moreFailed, setMoreFailed] = useState(false);
  const [pendingMarkCard, setPendingMarkCard] = useState<string | null>(null);
  const [focusReq, setFocusReq] = useState<FocusKind | null>(null);
  const [roundToken, setRoundToken] = useState(0);
  const [announcement, setAnnouncement] = useState<{ text: string; key: number } | null>(null);
  const [intervals, setIntervals] = useState<ReviewView['intervals']>();
  const [bootstrapFailed, setBootstrapFailed] = useState(false);
  const pending = useRef(false);
  const activeRoute = useRef(false);
  const wasOnReview = useRef(false);
  const isReturningToReview = useRef(false);
  const refreshAfterRating = useRef<ReconcileReason | null>(null);
  const readGeneration = useRef(0);
  const bootstrapPending = useRef<Promise<ReviewSessionSnapshot> | null>(null);
  const revealAfterBoot = useRef<string | null>(null);
  const columnRef = useRef<HTMLDivElement | null>(null);
  const changedAt = useRef(-Infinity);
  const dueShownRef = useRef(dueShown);
  const undoContext = useRef<{ cardId: string; kind: 'rated' | 'marked'; rating?: Rating; text: string } | null>(null);


  useEffect(() => { dueShownRef.current = dueShown; }, [dueShown]);

  const say = useCallback((text: string) => {
    if (!text) return;
    setAnnouncement((previous) => ({ text, key: (previous?.key ?? 0) + 1 }));
  }, []);

  const clearUnsubmittedAnswer = useCallback(() => {
    revealAfterBoot.current = null;
    setIntervals(undefined);
  }, []);

  const writeInputs = useCallback((mutate: (map: Map<string, string>) => void) => {
    const next = new Map(inputsRef.current);
    mutate(next);
    inputsRef.current = next;
    setInputs(next);
  }, []);

  const clearRoundTexts = useCallback(() => {
    writeInputs((map) => map.clear());
    lastTypedRef.current = null;
    undoContext.current = null;
  }, [writeInputs]);

  const applySnapshot = useCallback((next: ReviewPageSnapshot, keepSameStepDraft: boolean, keepSide = false) => {
    const before = currentRef.current;
    const newRound = next.phase === 'active' && (
      before.phase === 'active'
        ? before.step.sessionId !== next.step.sessionId
        : before.phase === 'boot'
          ? before.card.id !== next.card.id
          : roundSessionRef.current !== next.step.sessionId
    );
    if (newRound) clearRoundTexts();
    const unchanged = keepSameStepDraft && sameStep(before, next);
    if (!unchanged && !keepSide) clearUnsubmittedAnswer();
    if (!unchanged && keepSide) revealAfterBoot.current = null;
    if (unchanged && next.phase === 'active' && revealAfterBoot.current === next.card.id) {
      setIntervals(previewIntervals(next.fields, new Date(), { maxIntervalDays: next.maxIntervalDays }));
    }
    if (next.phase !== 'boot') revealAfterBoot.current = null;
    if ((next.phase === 'done' || next.phase === 'empty') && next.phase !== before.phase) {
      setRoundToken((token) => token + 1);
    }
    if (next.phase === 'active') roundSessionRef.current = next.step.sessionId;
    currentRef.current = next;
    setCurrent(next);
  }, [clearRoundTexts, clearUnsubmittedAnswer]);

  const focusOn = useCallback((snapshot: ReviewPageSnapshot) => {
    if (snapshot.phase === 'done') setFocusReq('done');
    else if (snapshot.phase === 'empty') setFocusReq('empty');
    else setFocusReq('q');
  }, []);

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
        next = await readAction();
        if (next.phase === 'boot') throw new Error('review browser cookie not stored');
      }
      if (generation === readGeneration.current && activeRoute.current && !pending.current) {
        setBootstrapFailed(false);
        if (reason === 'history') {
          setPageStep(null);
          setHiddenLast(null);
          setAnnouncement(null);
          setMoreFailed(false);
          setRoundToken((token) => token + 1);
        }
        applySnapshot(next, reason !== 'history');
        if (next.due !== dueShownRef.current) setDue(next.due);
      }
    } catch {
      if (needsBootstrap && generation === readGeneration.current && activeRoute.current) {
        setBootstrapFailed(true);
      }
    }
  }, [applySnapshot, initializeAction, readAction, setDue]);

  useEffect(() => {
    if (pathname !== '/review') {
      if (wasOnReview.current) isReturningToReview.current = true;
      queueMicrotask(() => {
        clearRoundTexts();
        setPageStep(null);
        setHiddenLast(null);
        setAnnouncement(null);
        setPendingMarkCard(null);
      });
      return;
    }
    wasOnReview.current = true;
    activeRoute.current = true;
    let mounted = true;
    queueMicrotask(() => {
      if (!mounted) return;
      const returning = isReturningToReview.current;
      if (returning) {
        isReturningToReview.current = false;
        clearUnsubmittedAnswer();
        clearRoundTexts();
      }
      void reconcile(returning ? 'history' : 'routine');
    });
    function handlePageShow(event: PageTransitionEvent) {
      if (!event.persisted) return;
      clearUnsubmittedAnswer();
      clearRoundTexts();
      void reconcile('history');
    }
    window.addEventListener('pageshow', handlePageShow);
    return () => {
      mounted = false;
      activeRoute.current = false;
      readGeneration.current += 1;
      window.removeEventListener('pageshow', handlePageShow);
    };
  }, [clearRoundTexts, clearUnsubmittedAnswer, pathname, reconcile]);

  useEffect(() => {
    if (!focusReq) return;
    const frame = requestAnimationFrame(() => {
      const root = columnRef.current;
      if (!root) return;
      const selector = focusReq === 'q' ? '[data-testid="rv-q"]'
        : focusReq === 'done' ? '[data-testid="rv-done-title"]' : '[data-testid="rv-empty-title"]';
      const target = root.querySelector<HTMLElement>(selector);
      target?.focus({ preventScroll: true });
      target?.scrollIntoView?.({ block: 'nearest' });
      setFocusReq(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [focusReq, current, intervals]);

  const activeId = current.phase === 'active' || current.phase === 'boot' ? current.card.id : null;
  const typed = activeId ? inputs.get(activeId) ?? '' : '';

  function handleType(text: string) {
    const id = currentRef.current.phase === 'active' || currentRef.current.phase === 'boot'
      ? currentRef.current.card.id : null;
    if (!id) return;
    writeInputs((map) => map.set(id, text));
  }

  function reveal() {
    resetChanged(changedAt);
    if (current.phase === 'boot') {
      revealAfterBoot.current = current.card.id;
      void reconcile();
      return;
    }
    if (current.phase !== 'active' || intervals) return;
    setIntervals(previewIntervals(current.fields, new Date(), { maxIntervalDays: current.maxIntervalDays }));
  }

  function flushQueuedRead(needsQueuedRead: boolean) {
    const queued = refreshAfterRating.current;
    refreshAfterRating.current = null;
    if (queued && (needsQueuedRead || queued === 'history')) void reconcile(queued);
  }

  async function rate(rating: Rating) {
    if (currentRef.current.phase !== 'active' || !intervals || pending.current) return;
    const snapshot = current.phase === 'active' ? current : null;
    if (!snapshot) return;
    pending.current = true;
    readGeneration.current += 1;
    let needsQueuedRead = true;
    const cardId = snapshot.card.id;
    const text = inputsRef.current.get(cardId) ?? '';
    try {
      const next = await rateAction(snapshot.step, rating);
      writeInputs((map) => map.delete(cardId));
      lastTypedRef.current = { cardId, text };
      setPageStep(null);
      setHiddenLast(null);
      applySnapshot(next, false);
      setDue(next.due);
      markChanged(changedAt);
      needsQueuedRead = next.phase === 'active';
      focusOn(next);
      if (next.last) {
        say(stepText(next.last.kind === 'rated'
          ? { state: 'rated', rating: next.last.rating }
          : { state: 'marked' }, isEnd(next)));
      }
    } catch {
      // Retry exactly this step: the server reconciles a write whose response was lost.
    } finally {
      pending.current = false;
      flushQueuedRead(needsQueuedRead);
    }
  }

  async function submitMark(step: ReviewStep, cardId: string) {
    if (pending.current) return;
    pending.current = true;
    readGeneration.current += 1;
    const text = inputsRef.current.get(cardId) ?? '';
    let needsQueuedRead = true;
    try {
      const next = await markAction(step);
      markChanged(changedAt);
      const accepted = !!next.last && next.last.kind === 'marked' && next.last.cardId === cardId;
      setDue(next.due);
      if (accepted) {
        writeInputs((map) => map.delete(cardId));
        lastTypedRef.current = { cardId, text };
        setPageStep(null);
        setHiddenLast(null);
        applySnapshot(next, false);
        focusOn(next);
        needsQueuedRead = next.phase === 'active';
        say(stepText({ state: 'marked' }, isEnd(next)));
      } else {
        const before = currentRef.current;
        const sameCard = before.phase === 'active' && next.phase === 'active' && next.card.id === before.card.id;
        setPageStep({ state: 'mark-stale' });
        setHiddenLast(null);
        applySnapshot(next, sameCard, sameCard);
        focusOn(next);
        say(stepAnnouncement({ state: 'mark-stale' }, next.last, isEnd(next)));
      }
    } catch {
      setPageStep({ state: 'mark-failed' });
      say(stepAnnouncement({ state: 'mark-failed' }, currentRef.current.last, isEnd(currentRef.current)));
    } finally {
      pending.current = false;
      flushQueuedRead(needsQueuedRead);
    }
  }

  useEffect(() => {
    if (!pendingMarkCard) return;
    if (current.phase === 'boot') return;
    const wanted = pendingMarkCard;
    const snapshot = current;
    queueMicrotask(() => {
      setPendingMarkCard(null);
      if (snapshot.phase === 'active' && snapshot.card.id === wanted) {
        void submitMark(snapshot.step, wanted);
      } else {
        markChanged(changedAt);
        setPageStep({ state: 'mark-stale' });
        setHiddenLast(null);
        focusOn(snapshot);
        say(stepAnnouncement({ state: 'mark-stale' }, snapshot.last, isEnd(snapshot)));
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, pendingMarkCard]);

  function mark() {
    const snapshot = currentRef.current;
    if (snapshot.phase === 'boot') {
      setPendingMarkCard(snapshot.card.id);
      void reconcile();
      return;
    }
    if (snapshot.phase !== 'active' || pending.current) return;
    void submitMark(snapshot.step, snapshot.card.id);
  }

  async function undo() {
    const snapshot = currentRef.current;
    const last = snapshot.last;
    if (!last || pending.current) return;
    const text = lastTypedRef.current?.cardId === last.cardId
      ? lastTypedRef.current.text
      : inputsRef.current.get(last.cardId) ?? '';
    undoContext.current = {
      cardId: last.cardId,
      kind: last.kind,
      rating: last.kind === 'rated' ? last.rating : undefined,
      text,
    };
    pending.current = true;
    readGeneration.current += 1;
    let needsQueuedRead = true;
    try {
      const result = await undoAction({ id: last.id, day: last.day });
      markChanged(changedAt);
      setDue(result.snapshot.due);
      const context = undoContext.current;
      if (result.outcome === 'undone') {
        const sameRound = result.snapshot.phase === 'active' &&
          result.snapshot.step.sessionId === roundSessionRef.current;
        setHiddenLast(null);
        applySnapshot(result.snapshot, false);
        if (context && sameRound) writeInputs((map) => map.set(context.cardId, context.text));
        lastTypedRef.current = null;
        if (context?.kind === 'rated') {
          if (result.snapshot.phase === 'active') {
            setIntervals(previewIntervals(result.snapshot.fields, new Date(),
              { maxIntervalDays: result.snapshot.maxIntervalDays }));
          }
          setPageStep({ state: 'undone', rating: context.rating ?? 1 });
          say(stepText({ state: 'undone', rating: context.rating ?? 1 }, false));
        } else {
          setPageStep(null);
          setAnnouncement(null);
        }
        focusOn(result.snapshot);
        needsQueuedRead = result.snapshot.phase === 'active';
      } else {
        const before = currentRef.current;
        const sameCard = result.snapshot.phase === 'active' && before.phase === 'active' &&
          result.snapshot.card.id === before.card.id;
        setHiddenLast(null);
        setPageStep({ state: result.outcome === 'refused-day' ? 'refused-day' : 'refused' });
        applySnapshot(result.snapshot, sameCard, sameCard);
        focusOn(result.snapshot);
        say(stepAnnouncement({ state: result.outcome === 'refused-day' ? 'refused-day' : 'refused' }, result.snapshot.last, isEnd(result.snapshot)));
        needsQueuedRead = result.snapshot.phase === 'active';
      }
    } catch {
      setPageStep({ state: 'undo-failed' });
      say(stepText({ state: 'undo-failed' }, isEnd(currentRef.current)));
    } finally {
      pending.current = false;
      flushQueuedRead(needsQueuedRead);
    }
  }

  async function readFreshSnapshot(): Promise<ReviewSessionSnapshot> {
    let next = await readAction();
    if (next.phase === 'boot') {
      bootstrapPending.current ??= initializeAction().finally(() => { bootstrapPending.current = null; });
      await bootstrapPending.current;
      next = await readAction();
      if (next.phase === 'boot') throw new Error('review browser cookie not stored');
    }
    return next;
  }

  async function more() {
    if (pending.current) return;
    pending.current = true;
    readGeneration.current += 1;
    setMoreFailed(false);
    let needsQueuedRead = true;
    try {
      const next = await readFreshSnapshot();
      const previous = currentRef.current;
      const prevSession = previous.phase === 'active' ? previous.step.sessionId : null;
      const nextSession = next.phase === 'active' ? next.step.sessionId : null;
      if (!prevSession || nextSession !== prevSession) {
        writeInputs((map) => map.clear());
        lastTypedRef.current = null;
      }
      applySnapshot(next, false);
      setIntervals(undefined);
      setPageStep(null);
      setHiddenLast(null);
      setAnnouncement(null);
      setDue(next.due);
      markChanged(changedAt);
      focusOn(next);
      needsQueuedRead = next.phase === 'active';
    } catch {
      setMoreFailed(true);
      say(t('review.more.failed'));
    } finally {
      pending.current = false;
      flushQueuedRead(needsQueuedRead);
    }
  }

  function onHandled(cardId: string, due: number | null) {
    if (due !== null) {
      const next = { ...currentRef.current, due };
      currentRef.current = next;
      setCurrent(next);
    }
    const last = currentRef.current.last;
    if (last && last.cardId === cardId) setHiddenLast(last.id);
    setPageStep(null);
  }

  function updateFollowup(cardId: string, index: number, chip: FollowupChipView) {
    setCurrent(previous => {
      if (previous.phase !== 'active' || previous.card.id !== cardId) return previous;
      const card = previous.card;
      const updated = { ...previous, card: {
        ...card,
        followupStates: card.followups.map((_, at) => at === index
          ? chip
          : card.followupStates?.[at] ?? { state: 'idle' as const }),
      } };
      currentRef.current = updated;
      return updated;
    });
  }

  const step = displayStep(pageStep, current, hiddenLast);
  const view: ReviewView = current.phase === 'active' || current.phase === 'boot'
    ? {
      phase: intervals ? 'answer' : 'question',
      card: current.card,
      index: current.index,
      total: current.total,
      typed,
      intervals,
      step,
    }
    : {
      ...current,
      phase: current.phase,
      step,
      moreFailed: moreFailed ? true : undefined,
      left: current.due,
    };

  return <>
    <ReviewInteraction view={view} onType={handleType} onReveal={reveal} onRate={rate}
      onMark={mark} onUndo={undo} onMore={more} onHandled={onHandled}
      onMoved={() => markChanged(changedAt)} onSay={say}
      changedAt={changedAt} columnRef={columnRef} listKey={`${roundToken}`}
      onFollowupStateChange={updateFollowup} />
    {!bootstrapFailed && current.phase !== 'boot' && <div className={styles.srOnly} role="status">
      {announcement && <span key={announcement.key}>{announcement.text}</span>}
    </div>}
    {bootstrapFailed && <p role="status">{t('card.resume.failed')}</p>}
  </>;
}
