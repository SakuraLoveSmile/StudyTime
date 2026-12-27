'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ImportScreen } from '@/components/import/ImportScreen';
import type { ImportInput, ImportOptions } from '@/lib/derive/import';
import { adoptDrafts, saveDraft, validateDraftQuote } from '@/app/actions/drafts';
import type { DraftRow, ImportView } from '@/lib/view/types';

export function ImportPageClient({ initialView }: { initialView: ImportView }) {
  const router = useRouter();
  const [view, setView] = useState(initialView);
  const [activeSource, setActiveSource] = useState(initialView.sourceId);
  const activeSourceRef = useRef(initialView.sourceId);
  const navEpochRef = useRef(0);
  const [nonce, setNonce] = useState(0);
  const [formKey, setFormKey] = useState(0);

  useEffect(() => {
    if (initialView.sourceId === activeSourceRef.current) return;
    navEpochRef.current += 1;
    activeSourceRef.current = initialView.sourceId;
    setActiveSource(initialView.sourceId);
    setView(initialView);
    setNonce(0);
    setFormKey((value) => value + 1);
  }, [initialView]);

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
    const epoch = navEpochRef.current;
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
    if (epoch !== navEpochRef.current) return;
    activeSourceRef.current = body.sourceId;
    setActiveSource(body.sourceId);
    setView({
      mode: input.mode,
      input: {
        url: input.mode === 'link' ? input.url : '',
        text: input.mode === 'text' ? input.text : '',
        fileName: input.mode === 'pdf' ? input.file?.name : undefined,
      },
      options: { decks: view.options.decks, deck: options.deck, kind: options.kind, size: options.size },
      phase: 'running',
      sourceId: body.sourceId,
      log: [],
    });
    router.replace(`/import?source=${body.sourceId}`);
  }

  async function rerun() {
    if (!view.sourceId) return;
    const epoch = navEpochRef.current;
    const response = await fetch(`/api/import/${view.sourceId}/rerun`, { method: 'POST' });
    if (!response.ok) throw new Error(await response.text());
    if (epoch !== navEpochRef.current) return;
    setView(previous => ({ ...previous, phase: 'running', drafts: undefined, summary: undefined, error: undefined, log: [] }));
    setNonce((value) => value + 1);
  }

  async function retryWithBrowser() {
    if (!view.sourceId) return;
    const response = await fetch(`/api/import/${view.sourceId}/browser`, { method: 'POST' });
    if (!response.ok) throw new Error(await response.text());
    setView({ ...view, phase: 'running', drafts: undefined, summary: undefined, error: undefined, log: [], browserAction: false });
    setNonce(value => value + 1);
  }

  async function adopt(ids: string[], listedIds: string[]) {
    if (!view.sourceId) return;
    const { href } = await adoptDrafts(view.sourceId, ids, listedIds);
    router.push(href);
  }

  function applyDraft(row: DraftRow) {
    setView(previous => previous.drafts ? {
      ...previous,
      drafts: { ...previous.drafts, rows: previous.drafts.rows.map(existing => existing.id === row.id ? row : existing) },
    } : previous);
  }

  return <ImportScreen
    key={formKey}
    view={view}
    onStart={start}
    onRerun={rerun}
    onAdopt={adopt}
    onOpenLesson={() => { if (view.sourceId) router.push(`/lesson/${view.sourceId}`); }}
    onValidateQuote={view.sourceId ? (quote) => validateDraftQuote(view.sourceId!, quote) : undefined}
    onSaveDraft={view.sourceId ? (cardId, values) => saveDraft(view.sourceId!, cardId, values) : undefined}
    onDraftSaved={applyDraft}
    onBrowserRetry={retryWithBrowser}
  />;
}
