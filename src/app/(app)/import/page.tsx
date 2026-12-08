import { redirect } from 'next/navigation';
import { getDb } from '@/lib/db/client';
import { getSource } from '@/lib/db/repo';
import { getImportView } from '@/lib/view/live-import';
import { ImportPageClient } from './ImportPageClient';

export const dynamic = 'force-dynamic';

export default async function ImportPage({ searchParams }: {
  searchParams: Promise<{ source?: string }>;
}) {
  const { source } = await searchParams;
  if (source && getSource(source, getDb())?.status === 'ready') redirect(`/lesson/${source}`);
  return <ImportPageClient initialView={getImportView(source)} />;
}