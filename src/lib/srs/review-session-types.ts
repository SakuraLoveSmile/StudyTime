import type { Rating } from '@/lib/derive/review';
import type { ReviewCard, ReviewView, DraftEditValues } from '@/lib/view/types';
import type { MaxIntervalDays } from '@/lib/settings/schema';
import type { PersistedCardFields, SrsCardFields } from './scheduler';

export interface ReviewStep {
  sessionId: string;
  revision: number;
  cardId: string;
}

/** The nine fields a rating writes, as they were before it. A card that was never scheduled has null in them. */
export type ScheduleBefore = { [K in keyof PersistedCardFields]: PersistedCardFields[K] | null };

/** review_sessions.last_step. Stays on the server: `before` never goes to the browser. */
export type StoredStep =
  | { kind: 'rated'; id: string; cardId: string; rating: Rating; first: boolean; requeued: boolean; before: ScheduleBefore }
  | { kind: 'marked'; id: string; cardId: string; markedAt: string }
  | { kind: 'undone'; id: string };

/** What the page gets. Not null only while this step can still be undone. */
export type LastStep =
  | { kind: 'rated'; id: string; day: string; cardId: string; rating: Rating }
  | { kind: 'marked'; id: string; day: string; cardId: string };

/** The browser echoes the day the server attached to LastStep. It grants no permission to undo. */
export type ReviewUndoTarget = Pick<LastStep, 'id' | 'day'>;

interface SnapshotBase { due: number; last: LastStep | null }

export type ReviewSessionSnapshot = SnapshotBase & (
  | {
    phase: 'active';
    step: ReviewStep;
    card: ReviewCard;
    fields: SrsCardFields;
    maxIntervalDays: MaxIntervalDays;
    index: number;
    total: number;
  }
  | { phase: 'done'; done: NonNullable<ReviewView['done']>; marked: ReviewCard[] }
  | { phase: 'empty'; nextDue: number; marked: ReviewCard[] });

/** The entry UI can render immediately, but no provisional question is scoreable. */
export type ReviewPageSnapshot = ReviewSessionSnapshot | (SnapshotBase & {
  phase: 'boot';
  card: ReviewCard;
  fields: SrsCardFields;
  maxIntervalDays: MaxIntervalDays;
  index: 1;
  total: number;
});

export interface ReviewUndoResult {
  outcome: 'undone' | 'refused' | 'refused-day';
  snapshot: ReviewSessionSnapshot;
}

export type HandleHow = 'back' | 'paused' | 'deleted';

/** due: the number beside 今日. */
export interface HandleOutcome {
  outcome: 'done' | 'gone';
  due: number;
}

/** gone: what is not there any more, so that saving can never work. Left out for any other failure. */
export type SaveFailure = { ok: false; gone?: 'card' | 'section' | 'source' };
export type HandleResult = ({ ok: true } & HandleOutcome) | SaveFailure;
export type OwnCardResult = { ok: true } | SaveFailure;

export interface OwnCardInput {
  id: string;
  sourceId: string;
  sectionId: string;
  values: DraftEditValues;
}
