import { cookies } from 'next/headers';
import { REVIEW_BROWSER_COOKIE, reviewBrowserDigest } from '@/lib/srs/review-browser';
import { openReviewSession, previewReviewSession } from '@/lib/srs/review-resume';
import { ReviewPageClient } from './ReviewPageClient';

export const dynamic = 'force-dynamic';

export default async function ReviewPage() {
  const browserDigest = reviewBrowserDigest((await cookies()).get(REVIEW_BROWSER_COOKIE)?.value);
  const initial = browserDigest ? openReviewSession(browserDigest) : previewReviewSession();
  return <ReviewPageClient initial={initial} />;
}
