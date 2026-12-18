import type { Db } from '@/lib/db/client';
import { getDb } from '@/lib/db/client';
import {
  claimBrowserAttempt,
  getLatestRun,
  getSource,
  startRun,
  updateSource,
} from '@/lib/db/repo';
import type { ModelClient } from '@/lib/distill/client';
import { hasImportJob, startImportJob } from '@/lib/distill/jobs';
import { executePipeline, type PipelineInput } from '@/lib/distill/pipeline';
import type { CardSize } from '@/lib/distill/targets';
import { browserBlockedReason } from '@/lib/ingest/browser-eligibility';
import type { BrowserLauncher, BrowserRenderer } from '@/lib/ingest/browser-render';
import type { Material } from '@/lib/view/types';

export interface BrowserAttemptDeps {
  db?: Db;
  client?: ModelClient;
  render?: BrowserRenderer;
  launch?: BrowserLauncher;
  timeoutMs?: number;
}

export type BrowserAttemptStart =
  | { ok: true; sourceId: string; runId: string }
  | { ok: false; status: 404 | 409; error: 'notFound' | 'running' | 'notEligible' };

/**
 * P1-06: start the single browser render attempt for the latest ordinary failed
 * link import. Persists the lock atomically before the job starts, so repeated
 * clicks, concurrent requests, refreshes and SSE reconnects cannot start it twice.
 */
export async function startBrowserAttempt(
  sourceId: string,
  deps: BrowserAttemptDeps = {},
): Promise<BrowserAttemptStart> {
  const db = deps.db ?? getDb();
  const source = getSource(sourceId, db);
  const latest = source ? getLatestRun(sourceId, db) : null;
  const jobRunning = source?.status === 'running' && hasImportJob(sourceId);
  const blocked = browserBlockedReason(source, latest, jobRunning);
  if (blocked || !source || !latest) {
    return {
      ok: false,
      status: blocked === 'notFound' ? 404 : 409,
      error: blocked === 'notFound' ? 'notFound' : blocked === 'running' ? 'running' : 'notEligible',
    };
  }
  if (!claimBrowserAttempt(latest.id, db)) {
    return { ok: false, status: 409, error: 'notEligible' };
  }

  const restoreLog = latest.log.map((line) => ({ ...line }));
  const restoreReason = source.failReason!;
  const run = startRun(sourceId, db, 'browser');
  updateSource(sourceId, { status: 'running', failReason: null, progress: 0 }, db);

  const kind = (source.options?.kind ?? 'auto') as 'auto' | Material;
  const size = (source.options?.size ?? 'standard') as CardSize;
  const input: PipelineInput = {
    mode: 'link',
    url: source.url!,
    deckId: source.deckId ?? null,
    kind,
    size,
  };
  startImportJob(sourceId, (notify) => executePipeline(sourceId, run.id, input, {
    db,
    client: deps.client,
    notify,
    browser: {
      restore: { reason: restoreReason, log: restoreLog },
      render: deps.render,
      launch: deps.launch,
      timeoutMs: deps.timeoutMs,
    },
  })).catch(() => {});
  return { ok: true, sourceId, runId: run.id };
}
