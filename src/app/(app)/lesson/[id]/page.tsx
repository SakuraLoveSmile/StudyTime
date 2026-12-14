import { notFound } from 'next/navigation';
import { LessonScreen } from '@/components/lesson/LessonScreen';
import { getLessonView } from '@/lib/view/live';

export const dynamic = 'force-dynamic';

export default async function LessonPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ view?: string }>;
}) {
  const { id } = await params;
  const { view } = await searchParams;
  const lesson = getLessonView(id, view === 'cheat' ? 'cheat' : 'read');
  if (!lesson) notFound();
  return <LessonScreen key={lesson.sourceId} view={lesson} />;
}