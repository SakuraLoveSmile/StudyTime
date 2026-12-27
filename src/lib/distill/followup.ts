import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { t } from '@/copy/zh-CN';
import type { Db } from '@/lib/db/client';
import { getDb } from '@/lib/db/client';
import { sourceSections } from '@/lib/db/schema';
import {
  finishRun,
  getCard,
  getFollowupCard,
  getLesson,
  getSource,
  getSourceText,
  getSettings,
  insertFollowupDraft,
  startRun,
} from '@/lib/db/repo';
import { extractPdf } from '@/lib/ingest/extract-pdf';
import { findQuote, quoteContext } from '@/lib/ingest/normalize';
import { pageOfOffset } from '@/lib/ingest/sections';
import { followupKey } from '@/lib/followup/key';
import type { FollowupActionResult, FollowupFailReason } from '@/lib/followup/types';
import type { LogLine, Where } from '@/lib/view/types';
import { createModelClient, ModelApiError, type ModelClient } from './client';
import { resolveModelId } from './model';
import { addUsage, costOf, ZERO_USAGE, type TokenUsage } from './pricing';

export interface FollowupOptions {
  db?: Db;
  client?: ModelClient;
}

interface Failure {
  reason: FollowupFailReason;
  detail: string;
}

function modelFailure(error: unknown): Failure {
  if (error instanceof ModelApiError) {
    if (/APIConnection|Timeout/i.test(error.code)) {
      return { reason: 'network', detail: t('import.log.err.network') };
    }
    if (error.code === 'ZodError' || error.code === 'SyntaxError' || /^\d{3}$/.test(error.code)) {
      return { reason: 'api', detail: t('import.log.err.api', { code: error.code }) };
    }
    return { reason: 'api', detail: t('import.log.err.api', { code: error.code }) };
  }
  const name = error instanceof Error ? error.name : 'UnknownError';
  return { reason: 'unexpected', detail: t('import.log.err.unexpected', { name }) };
}

function isUniqueConstraint(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code;
  return code === 'SQLITE_CONSTRAINT_UNIQUE' ||
    (error instanceof Error && /UNIQUE constraint failed: cards\.source_id, cards\.followup_key/.test(error.message));
}

/** Recompute the PDF page starts from the stored file; only use them when the text still matches byte for byte. */
async function pdfPageStarts(sourceId: string, fileName: string | null, storedText: string): Promise<number[] | undefined> {
  try {
    const data = new Uint8Array(await readFile(join(process.cwd(), 'data', 'files', fileName ?? `${sourceId}.pdf`)));
    const extracted = await extractPdf(data, fileName ?? `${sourceId}.pdf`);
    return extracted.text === storedText ? extracted.pageStarts : undefined;
  } catch {
    return undefined;
  }
}

function parentSectionFor(
  kind: 'web' | 'pdf' | 'text',
  sections: (typeof sourceSections.$inferSelect)[],
  card: NonNullable<ReturnType<typeof getCard>>,
) {
  if (card.whereKind === 'section') {
    return sections.find((section) => section.idx === card.whereN) ?? sections[0];
  }
  if (kind === 'pdf' && card.wherePage) {
    return sections.find((section) =>
      (section.pageStart ?? 1) <= card.wherePage! &&
      (section.pageEnd ?? section.pageStart ?? card.wherePage!) >= card.wherePage!) ?? sections[0];
  }
  return sections[0];
}

/**
 * P1-02 single-question generation: one model call, quote verification, one
 * pending draft and the source's review status. No fetch/classify/lesson.
 */
export async function executeFollowup(
  sourceId: string,
  cardId: string,
  question: string,
  options: FollowupOptions = {},
): Promise<FollowupActionResult> {
  const db = options.db ?? getDb();
  const source = getSource(sourceId, db);
  const parent = getCard(cardId, db);
  if (!source || !parent || parent.sourceId !== sourceId || parent.deletedAt !== null || !parent.followups.includes(question)) {
    return { state: 'failed', reason: 'unexpected' };
  }
  if (parent.status !== 'adopted' && parent.status !== 'pending') {
    return { state: 'failed', reason: 'unexpected' };
  }
  if (source.status === 'failed' || source.status === 'running') {
    return { state: 'failed', reason: 'unexpected' };
  }

  const key = followupKey(cardId, question);
  const existing = getFollowupCard(sourceId, key, db);
  if (existing?.status === 'pending') return { state: 'added' };
  if (existing?.status === 'adopted') return { state: 'generated' };

  const stored = getSourceText(sourceId, db);
  if (!stored) return { state: 'failed', reason: 'unexpected' };
  const sections = db
    .select()
    .from(sourceSections)
    .where(eq(sourceSections.sourceId, sourceId))
    .orderBy(sourceSections.idx)
    .all();
  const parentSection = parentSectionFor(source.kind, sections, parent);
  const sectionText = parentSection
    ? stored.text.slice(parentSection.start, parentSection.end)
    : stored.text;

  const model = resolveModelId(getSettings(db).modelId);
  const client = options.client ?? createModelClient();
  const run = startRun(sourceId, db);
  const runStarted = Date.now();
  let usage: TokenUsage = ZERO_USAGE;

  const finishFailure = (failure: Failure): FollowupActionResult => {
    finishRun(run.id, {
      status: 'failed',
      seconds: Number(((Date.now() - runStarted) / 1000).toFixed(1)),
      costUsd: costOf(model, usage),
      usage: usage as unknown as Record<string, unknown>,
      log: [{ step: 'followup', status: 'err', detail: failure.detail }],
    }, db);
    return { state: 'failed', reason: failure.reason };
  };

  if (client.requiresKey && !(process.env.OPENAI_API_KEY ?? '').trim()) {
    return finishFailure({ reason: 'noKey', detail: t('import.log.err.noKey') });
  }

  const followupStarted = Date.now();
  let result;
  try {
    result = await client.followup({
      question,
      title: source.title,
      sectionTitle: parentSection?.title ?? '',
      text: sectionText,
    }, { modelId: model });
    usage = addUsage(usage, result.usage);
  } catch (error) {
    return finishFailure(modelFailure(error));
  }
  const followupSeconds = Number(((Date.now() - followupStarted) / 1000).toFixed(1));

  const verifyStarted = Date.now();
  const match = findQuote(stored.text, result.data.card.quote);
  let verified = false;
  let before = '';
  let after = '';
  let where: Where = parent.whereKind === 'page'
    ? { kind: 'page', page: parent.wherePage ?? 1 }
    : { kind: 'section', n: parent.whereN ?? 1, title: parent.whereTitle ?? '' };
  let lessonSectionId = parent.lessonSectionId;
  if (match.verified) {
    verified = true;
    const context = quoteContext(stored.text, match.start, match.end, {
      sectionStarts: sections.map((section) => section.start),
    });
    before = context.before;
    after = context.after;
    const quoteSection = sections.find((section) => match.start >= section.start && match.start < section.end) ??
      parentSection;
    if (quoteSection) {
      const pageStarts = source.kind === 'pdf' ? await pdfPageStarts(sourceId, source.fileName, stored.text) : undefined;
      where = source.kind === 'pdf'
        ? { kind: 'page', page: pageStarts ? pageOfOffset(pageStarts, match.start)
          : quoteSection.pageStart ?? (parent.whereKind === 'page' ? parent.wherePage ?? 1 : 1) }
        : { kind: 'section', n: quoteSection.idx, title: quoteSection.title };
      const lesson = getLesson(sourceId, db);
      const own = lesson?.sections.find((section) => section.idx === quoteSection.idx) ??
        lesson?.sections.find((section) => section.title === quoteSection.title);
      lessonSectionId = own?.id ?? parent.lessonSectionId;
    }
  }
  const verifySeconds = Number(((Date.now() - verifyStarted) / 1000).toFixed(1));

  const card = result.data.card;
  const log: LogLine[] = [
    { step: 'followup', status: 'ok', detail: t('import.log.followup'), seconds: followupSeconds },
    {
      step: 'verify',
      status: verified ? 'ok' : 'warn',
      detail: verified
        ? t('import.log.verify', { passed: '1', total: '1' })
        : t('import.log.verify.warn', { passed: '0', total: '1', failed: '1' }),
      seconds: verifySeconds,
    },
  ];
  const finishDone = (state: 'added' | 'generated'): FollowupActionResult => {
    finishRun(run.id, {
      status: 'done',
      seconds: Number(((Date.now() - runStarted) / 1000).toFixed(1)),
      costUsd: costOf(model, usage),
      usage: usage as unknown as Record<string, unknown>,
      log,
    }, db);
    return { state };
  };

  try {
    insertFollowupDraft(sourceId, {
      q: question,
      one: card.one,
      pts: card.pts,
      deep: card.deep,
      followups: card.followups,
      difficulty: card.difficulty as 1 | 2 | 3,
      kind: card.kind,
      quote: card.quote,
      quoteBefore: before,
      quoteAfter: after,
      quoteVerified: verified,
      where,
      lessonSectionId,
      followupKey: key,
    }, db);
    return finishDone('added');
  } catch (error) {
    if (isUniqueConstraint(error)) {
      const raced = getFollowupCard(sourceId, key, db);
      if (raced?.status === 'pending') return finishDone('added');
      if (raced?.status === 'adopted') return finishDone('generated');
    }
    return finishFailure(modelFailure(error));
  }
}
