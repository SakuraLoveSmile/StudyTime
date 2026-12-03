import { notFound } from 'next/navigation';
import { fixtureView } from '@/lib/view/fixture';
import { FrameScreen } from './screens';

export default async function FramesPage({ searchParams }: {
  searchParams: Promise<{ state?: string }>;
}) {
  if (process.env.NODE_ENV === 'production') notFound();
  const { state = 'today' } = await searchParams;
  return <FrameScreen view={fixtureView(state)} />;
}
