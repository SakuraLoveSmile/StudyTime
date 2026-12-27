import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { getDocumentProxy } from 'unpdf';
import { t } from '@/copy/zh-CN';
import type { Db } from '@/lib/db/client';
import { getDb } from '@/lib/db/client';
import {
  discardPendingDrafts,
  finishRun,
  getOrCreateDeck,
  getSettings,
  getSource,
  getSourceText,
  insertDrafts,
  saveSourceText,
  setLesson,
  updateSource,
} from '@/lib/db/repo';
import { cards, runs } from '@/lib/db/schema';
import type { Card } from '@/lib/db/schema';
import {
  IngestError,
  httpFailure,
  isIngestError,
  networkFailure,
} from '@/lib/ingest/errors';
import { chunkSections, type Chunk } from '@/lib/ingest/chunk';
import { extractPdf, checkPdfLimits } from '@/lib/ingest/extract-pdf';
import { extractText } from '@/lib/ingest/extract-text';
import { extractWeb } from '@/lib/ingest/extract-web';
import { fetchPage, type FetchImpl } from '@/lib/ingest/fetch';
import {
  BrowserRenderError,
  isChallengeOrLoginPage,
  renderPageWithBrowser,
  type BrowserLauncher,
  type BrowserRenderer,
  type RenderedPage,
} from '@/lib/ingest/browser-render';
import { findQuote, quoteContext } from '@/lib/ingest/normalize';
import { pageOfOffset, type ExtractedSource, type Section } from '@/lib/ingest/sections';
import { repairOrphanedLessonSections } from './lesson-links';
import type { FailReason, LogLine, Material, Step } from '@/lib/view/types';
import { createModelClient, ModelApiError, type ModelClient } from './client';
import { DISTILL_CONCURRENCY, resolveModelId } from './model';
import { addUsage, costOf, ZERO_USAGE, type TokenUsage } from './pricing';
import type { DistillCard, LessonOutput } from './schemas';
import { chunkTarget, totalTarget, type CardSize } from './targets';

export interface PipelineInput {
  mode: 'link' | 'pdf' | 'text';
  url?: string;
  text?: string;
  fileName?: string;
  deckId?: string | null;
  kind: 'auto' | Material;
  size: CardSize;
}

export interface BrowserRestore {
  reason: FailReason;
  log: LogLine[];
}

export interface BrowserPipelineOptions {
  restore: BrowserRestore;
  render?: BrowserRenderer;
  launch?: BrowserLauncher;
  timeoutMs?: number;
}

export interface PipelineOptions {
  db?: Db;
  client?: ModelClient;
  fetchImpl?: FetchImpl;
  pdfData?: Uint8Array;
  pdfPages?: number;
  readPdf?: (sourceId: string, fileName: string) => Promise<{ data: Uint8Array; pages: number }>;
  extractPdf?: (data: Uint8Array, fileName: string) => Promise<ExtractedSource>;
  now?: () => Date;
  notify?: () => void;
  /** P1-06: run the link fetch step through the local isolated headless browser. */
  browser?: BrowserPipelineOptions;
}

class NoKeyError extends Error {}
class EmptyCardsError extends Error {}
class BrowserFailureError extends Error {}

interface VerifiedCard {
  card: DistillCard;
  sectionIdx: number;
  verified: boolean;
  before: string;
  after: string;
  where: { kind: 'section'; n: number; title: string } | { kind: 'page'; page: number };
}

function stepOrder(mode: PipelineInput['mode']): Step[] {
  return mode === 'text'
    ? ['extract', 'classify', 'distill', 'verify', 'lesson']
    : mode === 'link'
      ? ['fetch', 'extract', 'classify', 'distill', 'verify', 'lesson']
      : ['read', 'extract', 'classify', 'distill', 'verify', 'lesson'];
}

function fetchName(url: string): string {
  try {
    const parsed = new URL(url);
    const last = parsed.pathname.split('/').filter(Boolean).at(-1);
    return last || parsed.host;
  } catch {
    return url;
  }
}

function errorDetail(error: unknown): { reason: FailReason; detail: string; step?: Step } {
  if (error instanceof NoKeyError) {
    return { reason: 'noKey', detail: t('import.log.err.noKey') };
  }
  if (error instanceof EmptyCardsError) {
    return { reason: 'empty', detail: t('import.log.err.empty') };
  }
  if (isIngestError(error)) {
    return {
      reason: error.failure.reason,
      detail: t(error.failure.detailKey as never, error.failure.detailVars as never),
      step: error.failure.step,
    };
  }
  if (error instanceof ModelApiError) {
    return { reason: 'api', detail: t('import.log.err.api', { code: error.code }) };
  }
  const name = error instanceof Error ? error.name : 'UnknownError';
  return { reason: 'unexpected', detail: t('import.log.err.unexpected', { name }) };
}

function sectionFor(sections: Section[], idx: number): Section {
  return sections.find((section) => section.idx === idx) ?? sections[0]!;
}

/** Client content-validation failures after the one correction retry. */
function isLessonValidationError(error: unknown): boolean {
  return error instanceof ModelApiError && (error.code === 'SyntaxError' || error.code === 'ZodError');
}

function clipSummary(value: string): string {
  return Array.from(value.trim()).slice(0, 40).join('');
}

/** Data-only fallback summary: source title plus the first body sentences / section titles. */
function fallbackSummary(title: string, text: string, sections: Section[]): [string, string, string] {
  const sentences = text
    .split(/(?<=[。！？.!?])|\n+/u)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
  const pool = [title, ...sentences.slice(0, 2), ...sections.map((section) => section.title)]
    .map(clipSummary)
    .filter(Boolean);
  while (pool.length < 3) pool.push(pool.at(-1) ?? '资料');
  return [pool[0]!, pool[1]!, pool[2]!];
}

function quoteWhere(
  sourceKind: PipelineInput['mode'],
  text: string,
  sections: Section[],
  pageStarts: number[] | undefined,
  start: number,
  modelSectionIdx: number,
): VerifiedCard['where'] {
  if (sourceKind === 'pdf') {
    return { kind: 'page', page: pageOfOffset(pageStarts ?? [], start) };
  }
  const section = sections.find((entry) => start >= entry.start && start < entry.end) ?? sectionFor(sections, modelSectionIdx);
  return { kind: 'section', n: section.idx, title: section.title };
}

/**
 * SPEC §5.7 pipeline. The run row already exists; this function owns every
 * log line, progress update, draft write and the final source/run status.
 */
export async function executePipeline(
  sourceId: string,
  runId: string,
  input: PipelineInput,
  options: PipelineOptions = {},
): Promise<void> {
  const db = options.db ?? getDb();
  const client = options.client ?? createModelClient();
  const model = resolveModelId(getSettings(db).modelId);
  const notify = () => options.notify?.();
  const log: LogLine[] = [];
  const startedAt = new Map<number, number>();
  let current: { index: number; step: Step } | null = null;
  let usage: TokenUsage = ZERO_USAGE;
  const runStarted = Date.now();

  const persistLog = () => {
    db.update(runs).set({ log }).where(eq(runs.id, runId)).run();
    notify();
  };
  const begin = (step: Step): number => {
    log.push({ step, status: 'run', detail: '' });
    current = { index: log.length - 1, step };
    startedAt.set(log.length - 1, Date.now());
    persistLog();
    return log.length - 1;
  };
  const finishStep = (index: number, status: 'ok' | 'warn' | 'err', detail: string) => {
    const seconds = Number(((Date.now() - (startedAt.get(index) ?? Date.now())) / 1000).toFixed(1));
    log[index] = { ...log[index]!, status, detail, seconds };
    current = null;
    persistLog();
  };
  const running = (index: number, detail: string) => {
    log[index] = { ...log[index]!, detail };
    persistLog();
  };
  const progress = (patch: Parameters<typeof updateSource>[1]) => {
    updateSource(sourceId, patch, db);
    notify();
  };

  const fail = (error: unknown) => {
    const mapped = errorDetail(error);
    const step = mapped.step ?? current?.step ?? stepOrder(input.mode)[0]!;
    const index = current?.index ?? (() => {
      log.push({ step, status: 'err', detail: mapped.detail });
      return log.length - 1;
    })();
    log[index] = { step, status: 'err', detail: mapped.detail };
    discardPendingDrafts(sourceId, db);
    updateSource(sourceId, { status: 'failed', failReason: mapped.reason }, db);
    finishRun(runId, {
      status: 'failed',
      seconds: Number(((Date.now() - runStarted) / 1000).toFixed(1)),
      costUsd: costOf(model, usage),
      usage: usage as unknown as Record<string, unknown>,
      log,
    }, db);
    notify();
  };

  const failBrowser = () => {
    const browser = options.browser!;
    log.length = 0;
    for (const line of browser.restore.log) log.push({ ...line });
    let failedIndex = -1;
    for (let i = log.length - 1; i >= 0; i -= 1) {
      if (log[i]!.status === 'err') {
        failedIndex = i;
        break;
      }
    }
    if (failedIndex >= 0) log[failedIndex] = { ...log[failedIndex]!, browserFailed: true };
    else log.push({ step: 'fetch', status: 'err', detail: '', browserFailed: true });
    discardPendingDrafts(sourceId, db);
    updateSource(sourceId, { status: 'failed', failReason: browser.restore.reason }, db);
    finishRun(runId, {
      status: 'failed',
      seconds: Number(((Date.now() - runStarted) / 1000).toFixed(1)),
      costUsd: costOf(model, usage),
      usage: usage as unknown as Record<string, unknown>,
      log,
    }, db);
    notify();
  };

  try {
    if (client.requiresKey && !(process.env.OPENAI_API_KEY ?? '').trim()) {
      begin(stepOrder(input.mode)[0]!);
      throw new NoKeyError();
    }

    const source = getSource(sourceId, db);
    if (!source) throw new Error('source not found');

    let extracted: ExtractedSource;
    let pdfPages: number | undefined;
    if (input.mode === 'link') {
      if (options.browser) {
        const index = begin('fetch');
        running(index, t('import.log.browser.running'));
        let rendered: RenderedPage;
        try {
          const render = options.browser.render ?? renderPageWithBrowser;
          rendered = await render(input.url!, {
            timeoutMs: options.browser.timeoutMs,
            launch: options.browser.launch,
          });
          if (rendered.status < 200 || rendered.status >= 400) {
            throw new BrowserRenderError('http', rendered.status);
          }
          if (isChallengeOrLoginPage(rendered.html)) {
            throw new BrowserRenderError('navigation');
          }
        } catch {
          throw new BrowserFailureError();
        }
        finishStep(index, 'ok', t('import.log.browser.done'));
        const extractIndex = begin('extract');
        try {
          extracted = extractWeb(rendered.html, rendered.finalUrl || input.url!);
        } catch {
          throw new BrowserFailureError();
        }
        finishStep(extractIndex, 'ok', t('import.log.extract.web', {
          chars: String(extracted.chars), sections: String(extracted.sections.length),
        }));
      } else {
        const index = begin('fetch');
        let page;
        try {
          page = await fetchPage(input.url!, options.fetchImpl);
        } catch (error) {
          if (error instanceof IngestError) throw error;
          throw new IngestError(httpFailure(0));
        }
        finishStep(index, 'ok', t('import.log.fetch', {
          name: fetchName(page.finalUrl), kb: (page.bytes / 1000).toFixed(1),
        }));
        const extractIndex = begin('extract');
        try {
          extracted = extractWeb(page.html, page.finalUrl);
        } catch (error) {
          if (error instanceof IngestError) throw error;
          throw new IngestError(networkFailure(false));
        }
        finishStep(extractIndex, 'ok', t('import.log.extract.web', {
          chars: String(extracted.chars), sections: String(extracted.sections.length),
        }));
      }
    } else if (input.mode === 'pdf') {
      // fileName only locates the file on disk (<sourceId>.pdf); the uploaded name is source.title.
      const fileName = source.fileName ?? input.fileName ?? `${sourceId}.pdf`;
      const index = begin('read');
      const read = options.readPdf
        ? await options.readPdf(sourceId, fileName)
        : {
            data: options.pdfData ?? await readFile(join(process.cwd(), 'data', 'files', fileName)),
            pages: options.pdfPages ?? 0,
          };
      let pages = read.pages;
      if (!options.readPdf && options.pdfPages === undefined) {
        // unpdf transfers the buffer to its worker; probe a copy so extractPdf can open the original once.
        const document = await getDocumentProxy(new Uint8Array(read.data)) as unknown as { numPages: number };
        pages = document.numPages;
      }
      checkPdfLimits(read.data.byteLength, pages);
      pdfPages = pages;
      finishStep(index, 'ok', t('import.log.read', { name: source.title, pages: String(pages) }));
      const extractIndex = begin('extract');
      extracted = options.extractPdf
        ? await options.extractPdf(read.data, source.title)
        : await extractPdf(read.data, source.title);
      finishStep(extractIndex, 'ok', t('import.log.extract', {
        chars: String(extracted.chars), sections: String(extracted.sections.length),
      }));
    } else {
      const index = begin('extract');
      extracted = extractText(input.text ?? getSourceText(sourceId, db)?.text ?? '');
      finishStep(index, 'ok', t('import.log.extract', {
        chars: String(extracted.chars), sections: String(extracted.sections.length),
      }));
    }

    updateSource(sourceId, { title: extracted.title }, db);
    saveSourceText(sourceId, extracted.text, extracted.sections, db);
    progress({ progress: 10, pages: pdfPages ?? null });

    const classifyIndex = begin('classify');
    const classified = await client.classify({ title: extracted.title, text: extracted.text }, { modelId: model });
    usage = addUsage(usage, classified.usage);
    const material: Material = input.kind === 'auto' ? classified.data.material : input.kind;
    let deckId = input.deckId ?? null;
    if (!deckId) deckId = getOrCreateDeck(classified.data.deckName, db).id;
    updateSource(sourceId, { material, deckId }, db);
    finishStep(classifyIndex, 'ok', t(material === 'qa' ? 'import.log.classify.qa' : 'import.log.classify.article', {
      count: String(material === 'qa' ? classified.data.questionCount : extracted.sections.length),
    }));

    const distillIndex = begin('distill');
    const chunks = chunkSections(extracted.text, extracted.sections);
    const overall = totalTarget({
      material, size: input.size, chars: extracted.chars,
      questionCount: classified.data.questionCount, sectionCount: extracted.sections.length,
    });
    const collected: { card: DistillCard; chunk: Chunk }[] = [];
    let completed = 0;
    if (chunks.length === 0) throw new EmptyCardsError();
    running(distillIndex, t('import.log.distill.running', {
      chunk: '1', chunks: String(chunks.length), count: '0',
    }));
    for (let at = 0; at < chunks.length; at += DISTILL_CONCURRENCY) {
      const batch = chunks.slice(at, at + DISTILL_CONCURRENCY);
      const results = await Promise.all(batch.map(async (chunk) => {
        const section = sectionFor(extracted.sections, chunk.sectionIdx);
        const target = chunkTarget(overall, chunk.text.length, extracted.text.length);
        const result = await client.distill({
          title: extracted.title,
          sections: extracted.sections.map(({ idx, title }) => ({ idx, title })),
          sectionIdx: chunk.sectionIdx,
          sectionTitle: section.title,
          chunk: chunk.text,
          material,
          target,
        }, { modelId: model });
        usage = addUsage(usage, result.usage);
        return { chunk, cards: result.data.cards };
      }));
      for (const result of results) {
        completed += 1;
        collected.push(...result.cards.map((card) => ({ card, chunk: result.chunk })));
        progress({
          progress: Math.round(10 + 80 * completed / chunks.length),
          page: result.chunk.pageEnd ?? null,
          pages: pdfPages ?? null,
        });
        running(distillIndex, t('import.log.distill.running', {
          chunk: String(completed), chunks: String(chunks.length), count: String(collected.length),
        }));
      }
    }
    if (collected.length === 0) throw new EmptyCardsError();
    const qa = collected.filter((item) => item.card.kind === 'qa').length;
    finishStep(distillIndex, 'ok', t('import.log.distill', {
      count: String(collected.length), qa: String(qa), facts: String(collected.length - qa),
    }));

    const verifyIndex = begin('verify');
    const verified: VerifiedCard[] = collected.map(({ card, chunk }) => {
      const match = findQuote(extracted.text, card.quote);
      const sectionIdx = extracted.sections.some((section) => section.idx === card.sectionIdx)
        ? card.sectionIdx : chunk.sectionIdx;
      if (!match.verified) {
        const where: VerifiedCard['where'] = input.mode === 'pdf'
          ? { kind: 'page', page: chunk.pageStart ?? 1 }
          : (() => {
              const section = sectionFor(extracted.sections, sectionIdx);
              return { kind: 'section', n: section.idx, title: section.title };
            })();
        return { card, sectionIdx, verified: false, before: '', after: '', where };
      }
      const context = quoteContext(extracted.text, match.start, match.end, {
        sectionStarts: extracted.sections.map((section) => section.start),
      });
      return {
        card, sectionIdx, verified: true, before: context.before, after: context.after,
        where: quoteWhere(input.mode, extracted.text, extracted.sections, extracted.pageStarts, match.start, sectionIdx),
      };
    });
    const passed = verified.filter((card) => card.verified).length;
    finishStep(verifyIndex, passed === verified.length ? 'ok' : 'warn',
      t(passed === verified.length ? 'import.log.verify' : 'import.log.verify.warn', {
        passed: String(passed), total: String(verified.length), failed: String(verified.length - passed),
      }));
    progress({ progress: 95 });

    const lessonIndex = begin('lesson');
    const inserted: Card[] = insertDrafts(sourceId, verified.map((item) => ({
      q: item.card.q,
      one: item.card.one,
      pts: item.card.pts,
      deep: item.card.deep,
      followups: item.card.followups,
      difficulty: item.card.difficulty as 1 | 2 | 3,
      kind: item.card.kind,
      quote: item.card.quote,
      quoteBefore: item.before,
      quoteAfter: item.after,
      quoteVerified: item.verified,
      where: item.where,
    })), db);
    let lessonData: LessonOutput | null = null;
    try {
      const lessonResult = await client.lesson({
        title: extracted.title,
        sections: extracted.sections.map(({ idx, title }) => ({ idx, title })),
        cards: inserted.map((card) => ({ id: card.id, q: card.q })),
      }, { modelId: model });
      usage = addUsage(usage, lessonResult.usage);
      lessonData = lessonResult.data;
    } catch (error) {
      if (!isLessonValidationError(error)) throw error;
    }
    const cardIds = new Set(inserted.map((card) => card.id));
    const seen = new Set<string>();
    const valid = lessonData !== null &&
      lessonData.sections.length >= 3 && lessonData.sections.length <= 8 &&
      lessonData.sections.every((section) =>
        section.cardIds.every((id) => cardIds.has(id) && !seen.has(id) && (seen.add(id), true))) &&
      seen.size === inserted.length;
    const planned = valid && lessonData
      ? lessonData.sections.map((section) => ({ title: section.title, cardIds: section.cardIds }))
      : extracted.sections
        .map((section) => ({
          title: section.title,
          cardIds: inserted
            .filter((card, index) => verified[index]!.sectionIdx === section.idx)
            .map((card) => card.id),
        }))
        .filter((section) => section.cardIds.length > 0);
    const summary = (lessonData?.summary ?? fallbackSummary(extracted.title, extracted.text, extracted.sections)) as [string, string, string];
    const lessonSections = setLesson(
      sourceId,
      summary,
      planned.map((section) => ({ title: section.title })),
      db,
    );
    const bySection = new Map(planned.map((section, index) => [index, section.cardIds]));
    db.transaction((tx) => {
      lessonSections.forEach((row, index) => {
        for (const cardId of bySection.get(index) ?? []) {
          tx.update(cards).set({ lessonSectionId: row.id }).where(eq(cards.id, cardId)).run();
        }
      });
    });
    repairOrphanedLessonSections(db, sourceId);
    const lessonDetail = t('import.log.lesson', { sections: String(lessonSections.length) });
    finishStep(lessonIndex, valid ? 'ok' : 'warn', valid ? lessonDetail : `${lessonDetail} · 回退`);

    updateSource(sourceId, { status: 'review', progress: 100, failReason: null }, db);
    finishRun(runId, {
      status: 'done',
      seconds: Number(((Date.now() - runStarted) / 1000).toFixed(1)),
      costUsd: costOf(model, usage),
      usage: usage as unknown as Record<string, unknown>,
      log,
    }, db);
    notify();
  } catch (error) {
    if (error instanceof BrowserFailureError && options.browser) failBrowser();
    else fail(error);
  }
}
