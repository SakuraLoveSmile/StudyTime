import { notFound } from 'next/navigation';
import { fixtureView } from '@/lib/view/fixture';
import { FrameScreen } from './screens';

export default async function FramesPage({ searchParams }: {
  searchParams: Promise<{ state?: string; scale?: string }>;
}) {
  if (process.env.NODE_ENV === 'production') notFound();
  const { state = 'today', scale } = await searchParams;
  const parsed = scale === undefined ? undefined : Number(scale);
  return <FrameScreen view={fixtureView(state, { scale: Number.isFinite(parsed) ? parsed : undefined })} />;
}
