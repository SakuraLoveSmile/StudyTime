import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod/v4';
import { t } from '@/copy/zh-CN';
import { getDb } from '@/lib/db/client';
import { createSource, finishRun, listDecks, startRun } from '@/lib/db/repo';
import { nonWhitespaceChars } from '@/lib/ingest/normalize';
import { executePipeline, type PipelineInput } from '@/lib/distill/pipeline';
import { startImportJob } from '@/lib/distill/jobs';

const optionsSchema = z.object({
  deck: z.string().default('auto'),
  kind: z.enum(['auto', 'qa', 'article']).default('auto'),
  size: z.enum(['small', 'standard', 'large']).default('standard'),
});

function textTitle(text: string): string {
  const first = text.split('\n').find((line) => line.trim().length > 0)?.trim() ?? '';
  return Array.from(first).slice(0, 12).join('') || 'text';
}

export async function POST(request: Request): Promise<Response> {
  const form = await request.formData().catch(() => null);
  if (!form) return Response.json({ error: 'invalid form' }, { status: 400 });
  const mode = String(form.get('mode') ?? '');
  if (mode !== 'link' && mode !== 'pdf' && mode !== 'text') {
    return Response.json({ error: 'invalid mode' }, { status: 400 });
  }
  const options = optionsSchema.safeParse({
    deck: String(form.get('deck') ?? 'auto'),
    kind: String(form.get('kind') ?? 'auto'),
    size: String(form.get('size') ?? 'standard'),
  });
  if (!options.success) return Response.json({ error: 'invalid options' }, { status: 400 });

  const db = getDb();
  const deckId = options.data.deck === 'auto'
    ? null
    : listDecks(db).find((deck) => deck.id === options.data.deck)?.id ?? null;
  if (options.data.deck !== 'auto' && !deckId) {
    return Response.json({ error: 'unknown deck' }, { status: 400 });
  }

  let input: PipelineInput;
  let title = 'source';
  let url: string | null = null;
  let fileName: string | null = null;
  let file: File | null = null;
  if (mode === 'link') {
    const value = String(form.get('url') ?? '').trim();
    if (!URL.canParse(value) || !/^https?:\/\//i.test(value)) {
      return Response.json({ error: 'invalid url' }, { status: 400 });
    }
    input = { mode, url: value, deckId, kind: options.data.kind, size: options.data.size };
    title = value;
    url = value;
  } else if (mode === 'text') {
    const value = String(form.get('text') ?? '');
    if (nonWhitespaceChars(value) < 200) {
      return Response.json({ error: 'text too short' }, { status: 400 });
    }
    input = { mode, text: value, deckId, kind: options.data.kind, size: options.data.size };
    title = textTitle(value);
  } else {
    const upload = form.get('file');
    if (!(upload instanceof File) || (upload.type !== 'application/pdf' && !upload.name.toLowerCase().endsWith('.pdf'))) {
      return Response.json({ error: 'invalid pdf' }, { status: 400 });
    }
    if (upload.size > 30 * 1024 * 1024) {
      const sourceId = randomUUID();
      const source = createSource({
        id: sourceId, deckId, kind: 'pdf', title: upload.name, status: 'failed', failReason: 'tooLarge',
        options: options.data,
      }, db);
      const run = startRun(source.id, db);
      finishRun(run.id, {
        status: 'failed', seconds: 0,
        log: [{
          step: 'read', status: 'err', seconds: 0,
          detail: t('import.log.err.tooLarge', { pages: '0', mb: (upload.size / 1_000_000).toFixed(1) }),
        }],
      }, db);
      return Response.json({ sourceId: source.id }, { status: 202 });
    }
    file = upload;
    input = { mode, fileName: upload.name, deckId, kind: options.data.kind, size: options.data.size };
    title = upload.name;
    fileName = upload.name;
  }

  const sourceId = randomUUID();
  if (file) {
    const directory = join(process.cwd(), 'data', 'files');
    await mkdir(directory, { recursive: true });
    await writeFile(join(directory, `${sourceId}.pdf`), new Uint8Array(await file.arrayBuffer()));
    fileName = `${sourceId}.pdf`;
  }

  const source = createSource({
    id: sourceId,
    deckId,
    kind: mode === 'link' ? 'web' : mode === 'pdf' ? 'pdf' : 'text',
    title,
    url,
    fileName,
    status: 'running',
    options: options.data,
  }, db);
  const run = startRun(source.id, db);
  startImportJob(source.id, (notify) => executePipeline(source.id, run.id, input, { db, notify }))
    .catch(() => {});
  return Response.json({ sourceId: source.id }, { status: 202 });
}