import { getReviewQueue } from '@/lib/view/live';
import { ReviewPageClient } from './ReviewPageClient';

export const dynamic = 'force-dynamic';

export default function ReviewPage() {
  const { queue, nextDue, srs } = getReviewQueue();
  return <ReviewPageClient queue={queue} nextDue={nextDue} srs={srs} />;
}