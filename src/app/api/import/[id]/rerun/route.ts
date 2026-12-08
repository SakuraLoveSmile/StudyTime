import { getDb } from '@/lib/db/client';
import {
  discardPendingDrafts,
  getSource,
  getSourceText,
  startRun,
  updateSource,
} from '@/lib/db/repo';
import type { PipelineInput } from '@/lib/distill/pipeline';
import { executePipeline } from '@/lib/distill/pipeline';
import type { CardSize } from '@/lib/distill/targets';
import { startImportJob } from '@/lib/distill/jobs';
import type { Material } from '@/lib/view/types';

export async function POST(_request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await context.params;
  const db = getDb();
  const source = getSource(id, db);
  if (!source) return Response.json({ error: 'not found' }, { status: 404 });

  const kind = (source.options?.kind ?? 'auto') as 'auto' | Material;
  const size = (source.options?.size ?? 'standard') as CardSize;
  const deckId = source.deckId ?? null;
  let input: PipelineInput;
  if (source.kind === 'web') {
    if (!source.url) return Response.json({ error: 'missing url' }, { status: 400 });
    input = { mode: 'link', url: source.url, deckId, kind, size };
  } else if (source.kind === 'pdf') {
    input = { mode: 'pdf', fileName: source.fileName ?? `${id}.pdf`, deckId, kind, size };
  } else {
    const text = getSourceText(id, db)?.text ?? '';
    if (text.length === 0) return Response.json({ error: 'missing text' }, { status: 400 });
    input = { mode: 'text', text, deckId, kind, size };
  }

  discardPendingDrafts(id, db);
  updateSource(id, { status: 'running', failReason: null, progress: 0 });
  const run = startRun(id, db);
  startImportJob(id, (notify) => executePipeline(id, run.id, input, { db, notify })).catch(() => {});
  return Response.json({ sourceId: id }, { status: 202 });
}