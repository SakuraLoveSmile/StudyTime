import { and, eq } from 'drizzle-orm';
import type { Db } from '@/lib/db/client';
import { getDb } from '@/lib/db/client';
import { cards } from '@/lib/db/schema';
import {
  getLatestRun,
  getSource,
  getSourceText,
  listDecks,
  listSources,
} from '@/lib/db/repo';
import { hasImportJob } from '@/lib/distill/jobs';
import { canOfferBrowserAttempt } from '@/lib/ingest/browser-eligibility';
import type { ImportMode, ImportView, LogLine } from '@/lib/view/types';

function modeOf(kind: 'web' | 'pdf' | 'text'): ImportMode {
  return kind === 'web' ? 'link' : kind;
}

function idleView(db: Db): ImportView {
  const decks = listDecks(db).map((deck) => ({ id: deck.id, name: deck.name }));
  const previous = listSources(db)
    .map((source) => source.options?.deck)
    .find((deck) => deck && deck !== 'auto' && decks.some((entry) => entry.id === deck));
  return {
    mode: 'link',
    input: { url: '', text: '' },
    options: { decks, deck: previous ?? 'auto', kind: 'auto', size: 'standard' },
    phase: 'idle',
    log: [],
  };
}

/** 没有 source 时是空表单；有 source 时按状态给出 running / review / error 视图。 */
export function getImportView(sourceId?: string | null, db: Db = getDb()): ImportView {
  if (!sourceId) return idleView(db);
  const source = getSource(sourceId, db);
  if (!source) return idleView(db);
  const decks = listDecks(db).map((deck) => ({ id: deck.id, name: deck.name }));
  const run = getLatestRun(sourceId, db);
  const log: LogLine[] = run?.log ?? [];
  const pending = db
    .select()
    .from(cards)
    .where(and(eq(cards.sourceId, sourceId), eq(cards.status, 'pending')))
    .orderBy(cards.idx)
    .all();
  const view: ImportView = {
    mode: modeOf(source.kind),
    input: {
      url: source.url ?? '',
      text: source.kind === 'text' ? getSourceText(sourceId, db)?.text ?? '' : '',
      fileName: source.kind === 'pdf' ? source.title : undefined,
    },
    options: {
      decks,
      deck: source.options?.deck ?? 'auto',
      kind: source.options?.kind ?? 'auto',
      size: source.options?.size ?? 'standard',
    },
    phase: source.status === 'running' ? 'running' : source.status === 'failed' ? 'error' : 'review',
    sourceId,
    log,
  };
  if (run?.status === 'done') {
    view.summary = { kind: 'done', seconds: run.seconds ?? 0, cost: run.costUsd ?? 0 };
  } else if (run?.status === 'failed') {
    view.summary = { kind: 'stopped' };
  }
  if (source.status === 'failed') {
    view.error = { reason: source.failReason ?? 'unexpected' };
  }
  const jobRunning = source.status === 'running' && hasImportJob(sourceId);
  if (canOfferBrowserAttempt(source, run, jobRunning)) {
    view.browserAction = true;
  }
  if (pending.length > 0) {
    view.drafts = {
      total: pending.length,
      rows: pending.toSorted((a, b) => Number(a.quoteVerified) - Number(b.quoteVerified)).map((card) => ({
        id: card.id,
        q: card.q,
        a: card.one,
        one: card.one,
        pts: card.pts,
        deep: card.deep,
        quote: card.quote,
        verified: card.quoteVerified,
        followup: card.followupKey !== null,
      })),
    };
  }
  return view;
}