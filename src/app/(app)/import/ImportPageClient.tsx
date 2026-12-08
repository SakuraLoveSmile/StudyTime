'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ImportScreen } from '@/components/import/ImportScreen';
import type { ImportInput, ImportOptions } from '@/lib/derive/import';
import { adoptDrafts } from '@/app/actions/drafts';
import type { ImportView } from '@/lib/view/types';

export function ImportPageClient({ initialView }: { initialView: ImportView }) {
  const router = useRouter();
  const [view, setView] = useState(initialView);
  const [activeSource, setActiveSource] = useState(initialView.sourceId);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    if (!activeSource) return;
    const events = new EventSource(`/api/import/${activeSource}/events`);
    events.onmessage = (event) => {
      const next = JSON.parse(event.data) as ImportView;
      setView(next);
      if (next.phase !== 'running') events.close();
    };
    return () => events.close();
  }, [activeSource, nonce]);

  async function start(input: ImportInput, options: ImportOptions) {
    if (view.sourceId && (view.phase === 'review' || view.phase === 'error')) {
      const response = await fetch(`/api/import/${view.sourceId}/rerun`, { method: 'POST' });
      if (!response.ok) throw new Error(await response.text());
      setView({ ...view, phase: 'running', drafts: undefined, summary: undefined, error: undefined, log: [] });
      setNonce((value) => value + 1);
      return;
    }
    const form = new FormData();
    form.set('mode', input.mode);
    if (input.mode === 'link') form.set('url', input.url);
    if (input.mode === 'text') form.set('text', input.text);
    if (input.mode === 'pdf' && input.file) form.set('file', input.file);
    form.set('deck', options.deck);
    form.set('kind', options.kind);
    form.set('size', options.size);
    const response = await fetch('/api/import', { method: 'POST', body: form });
    if (!response.ok) throw new Error(await response.text());
    const body = await response.json() as { sourceId: string };
    setActiveSource(body.sourceId);
    router.replace(`/import?source=${body.sourceId}`);
  }

  async function adopt(ids: string[]) {
    if (!view.sourceId) return;
    const { href } = await adoptDrafts(view.sourceId, ids);
    router.push(href);
  }

  return <ImportScreen
    view={view}
    onStart={start}
    onAdopt={adopt}
    onOpenLesson={() => { if (view.sourceId) router.push(`/lesson/${view.sourceId}`); }}
  />;
}