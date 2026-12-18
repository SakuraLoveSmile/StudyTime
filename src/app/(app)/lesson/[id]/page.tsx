import { notFound } from 'next/navigation';
import { LessonScreen } from '@/components/lesson/LessonScreen';
import { SearchRouteBridge } from '@/components/lesson/SearchRouteBridge';
import { isValidSearchToken } from '@/components/search/returnContext';
import { getDb } from '@/lib/db/client';
import { isSearchTargetEligible } from '@/lib/db/search-repo';
import { getLessonView } from '@/lib/view/live';

export const dynamic = 'force-dynamic';

export default async function LessonPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ view?: string; card?: string; token?: string }>;
}) {
  const { id } = await params;
  const { view, card, token } = await searchParams;
  const candidate = typeof card === 'string' && card.length > 0 && isValidSearchToken(token)
    ? { cardId: card, token }
    : null;
  const lesson = getLessonView(id, view === 'cheat' ? 'cheat' : 'read');
  if (!lesson) {
    if (candidate) return <SearchRouteBridge sourceId={id} cardId={candidate.cardId} token={candidate.token} />;
    notFound();
  }
  const eligible = candidate ? isSearchTargetEligible(id, candidate.cardId, getDb()) : false;
  const key = candidate
    ? `${lesson.sourceId}:${candidate.token}:${candidate.cardId}`
    : lesson.sourceId;
  return <LessonScreen key={key} view={lesson}
    searchCandidate={candidate ? { ...candidate, eligible } : undefined} />;
}
