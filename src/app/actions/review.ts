'use server';

import { randomUUID } from 'node:crypto';
import { cookies, headers } from 'next/headers';
import { REVIEW_BROWSER_COOKIE, reviewBrowserDigest } from '@/lib/srs/review-browser';
import { markReviewStep, openReviewSession, previewReviewSession, rateReviewStep, undoReviewStep } from '@/lib/srs/review-resume';
import type { ReviewStep, ReviewUndoTarget } from '@/lib/srs/review-session-types';

const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

function isCanonicalDay(day: unknown): day is string {
  if (typeof day !== 'string' || !DAY_KEY.test(day)) return false;
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const date = new Date(y, m - 1, d);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
}

function isValidStep(step: unknown): step is ReviewStep {
  if (!step || typeof step !== 'object') return false;
  const candidate = step as Partial<ReviewStep>;
  return typeof candidate.sessionId === 'string' && candidate.sessionId.trim().length > 0 &&
    typeof candidate.cardId === 'string' && candidate.cardId.trim().length > 0 &&
    Number.isSafeInteger(candidate.revision) && (candidate.revision as number) >= 0;
}

async function currentBrowserDigest() {
  return reviewBrowserDigest((await cookies()).get(REVIEW_BROWSER_COOKIE)?.value);
}

/** Navigation caches may restore old React state instead of running the page loader. */
export async function reconcileReviewSession() {
  const browserDigest = await currentBrowserDigest();
  return browserDigest ? openReviewSession(browserDigest) : previewReviewSession();
}

/**
 * Content GETs never mint identities. With IndexedDB, simultaneous first tabs
 * send the same atomically persisted token. All bootstraps share a same-origin
 * Web Lock when available; the null fallback requires it. The cookie is
 * available before any score is accepted.
 */
export async function bootstrapReviewSession(browserToken: string | null) {
  const cookieStore = await cookies();
  const existing = reviewBrowserDigest(cookieStore.get(REVIEW_BROWSER_COOKIE)?.value);
  if (existing) return openReviewSession(existing);

  const token = browserToken === null ? randomUUID() : browserToken;
  const digest = reviewBrowserDigest(token);
  if (!digest) throw new Error('invalid review browser token');
  const now = new Date();
  // Orient expiration to the same local midnight as the schedule, so the
  // cookie cannot expire in the middle of a round at its age boundary.
  const expires = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 8);
  const scheme = (await headers()).get('x-forwarded-proto')?.split(',')[0]?.trim();
  const session = openReviewSession(digest, now);
  cookieStore.set(REVIEW_BROWSER_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: scheme === 'https',
    path: '/review',
    expires,
  });
  return session;
}

/** The answer textarea stays client-only; submission is a step and a rating. */
export async function rateReviewSession(step: ReviewStep, rating: number) {
  const browserDigest = await currentBrowserDigest();
  if (!browserDigest) throw new Error('missing review browser');
  return rateReviewStep(browserDigest, step, rating);
}

export async function markReviewSession(step: ReviewStep) {
  const browserDigest = await currentBrowserDigest();
  if (!browserDigest) throw new Error('missing review browser');
  if (!isValidStep(step)) throw new Error('invalid review step');
  return markReviewStep(browserDigest, step);
}

export async function undoReviewSession(target: ReviewUndoTarget) {
  const browserDigest = await currentBrowserDigest();
  if (!browserDigest) throw new Error('missing review browser');
  if (!target || typeof target.id !== 'string' || target.id.trim().length === 0 || !isCanonicalDay(target.day)) {
    throw new Error('invalid undo target');
  }
  return undoReviewStep(browserDigest, { id: target.id, day: target.day });
}
