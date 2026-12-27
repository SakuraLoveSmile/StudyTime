import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import OpenAI from 'openai';
import { zodResponseFormat } from 'openai/helpers/zod';
import type {
  ChatCompletion,
  ChatCompletionChunk,
  ChatCompletionCreateParamsNonStreaming,
  ChatCompletionCreateParamsStreaming,
} from 'openai/resources/chat/completions';
import type { CompletionUsage } from 'openai/resources/completions';
import { z } from 'zod/v4';
import type { Material } from '@/lib/view/types';
import { baseUrl, MAX_RETRIES, MAX_TOKENS, modelId } from './model';
import { addUsage, ZERO_USAGE, type TokenUsage } from './pricing';
import {
  SYSTEM_CLASSIFY,
  SYSTEM_DISTILL,
  SYSTEM_FOLLOWUP,
  SYSTEM_LESSON,
  classifyUser,
  distillPrefix,
  distillUser,
  followupUser,
  lessonUser,
  type PromptSection,
} from './prompts';
import {
  classifySchema,
  distillSchema,
  followupSchema,
  lessonSchema,
  type ClassifyOutput,
  type DistillOutput,
  type FollowupOutput,
  type LessonOutput,
} from './schemas';

export class ModelApiError extends Error {
  readonly code: string;

  constructor(code: string, cause?: unknown) {
    super(`model api error: ${code}`, { cause });
    this.name = 'ModelApiError';
    this.code = code;
  }
}

function asModelError(error: unknown): ModelApiError {
  if (error instanceof ModelApiError) return error;
  const status = (error as { status?: number } | null)?.status;
  const name = error instanceof Error ? error.name : 'error';
  return new ModelApiError(status ? String(status) : name, error);
}

function toUsage(usage: CompletionUsage | null | undefined): TokenUsage {
  if (!usage) return ZERO_USAGE;
  const cached = usage.prompt_tokens_details?.cached_tokens ?? 0;
  return {
    inputTokens: Math.max(0, usage.prompt_tokens - cached),
    outputTokens: usage.completion_tokens,
    cacheCreationInputTokens: usage.prompt_tokens_details?.cache_write_tokens ?? 0,
    cacheReadInputTokens: cached,
  };
}

function parseJson(text: string): unknown {
  const trimmed = text.trim();
  const withoutFence = trimmed.replace(/^```(?:json)?\s*/iu, '').replace(/\s*```$/u, '');
  return JSON.parse(withoutFence);
}

function isFallbackWorthy(error: unknown): boolean {
  if (error instanceof z.ZodError || error instanceof SyntaxError) return false;
  const status = (error as { status?: number } | null)?.status;
  if (status === 400 || status === 422) return true;
  const message = error instanceof Error ? error.message : '';
  return /(?:response_format|json_schema|json schema|structured output)[^\n]{0,80}(?:not supported|unsupported)|(?:not supported|unsupported)[^\n]{0,80}(?:response_format|json_schema|json schema|structured output)/i.test(message);
}

export interface ClassifyInput { title: string; text: string }

export interface DistillInput {
  title: string;
  sections: PromptSection[];
  sectionIdx: number;
  sectionTitle: string;
  chunk: string;
  material: Material;
  target: number;
}

export interface FollowupInput {
  question: string;
  title: string;
  sectionTitle: string;
  text: string;
}

export interface LessonInput {
  title: string;
  sections: PromptSection[];
  cards: { id: string; q: string }[];
}

export interface ModelResult<T> { data: T; usage: TokenUsage }

export interface ModelCallOptions { modelId?: string }

export interface ModelClient {
  readonly requiresKey: boolean;
  classify(input: ClassifyInput, options?: ModelCallOptions): Promise<ModelResult<ClassifyOutput>>;
  distill(input: DistillInput, options?: ModelCallOptions): Promise<ModelResult<DistillOutput>>;
  followup(input: FollowupInput, options?: ModelCallOptions): Promise<ModelResult<FollowupOutput>>;
  lesson(input: LessonInput, options?: ModelCallOptions): Promise<ModelResult<LessonOutput>>;
}

export function classifyRequest(input: ClassifyInput, model = modelId()): ChatCompletionCreateParamsNonStreaming {
  return {
    model,
    max_tokens: MAX_TOKENS.classify,
    messages: [
      { role: 'system', content: SYSTEM_CLASSIFY },
      { role: 'user', content: classifyUser(input.title, input.text) },
    ],
    response_format: zodResponseFormat(classifySchema, 'classify_output'),
  };
}

export function distillRequest(input: DistillInput, model = modelId()): ChatCompletionCreateParamsStreaming {
  return {
    model,
    max_tokens: MAX_TOKENS.distill,
    stream: true,
    stream_options: { include_usage: true },
    messages: [
      { role: 'system', content: SYSTEM_DISTILL },
      {
        role: 'user',
        content: [
          distillPrefix(input.title, input.sections, input.material, input.target),
          '',
          distillUser(input.sectionIdx, input.sectionTitle, input.chunk, input.target),
        ].join('\n'),
      },
    ],
    response_format: zodResponseFormat(distillSchema, 'distill_output'),
  };
}

export function followupRequest(input: FollowupInput, model = modelId()): ChatCompletionCreateParamsNonStreaming {
  return {
    model,
    max_tokens: MAX_TOKENS.followup,
    messages: [
      { role: 'system', content: SYSTEM_FOLLOWUP },
      { role: 'user', content: followupUser(input.question, input.sectionTitle, input.text) },
    ],
    response_format: zodResponseFormat(followupSchema, 'followup_output'),
  };
}

export function lessonRequest(input: LessonInput, model = modelId()): ChatCompletionCreateParamsNonStreaming {
  return {
    model,
    max_tokens: MAX_TOKENS.lesson,
    messages: [
      { role: 'system', content: SYSTEM_LESSON },
      { role: 'user', content: lessonUser(input.sections, input.cards) },
    ],
    response_format: zodResponseFormat(lessonSchema, 'lesson_output'),
  };
}

type AnyParams = ChatCompletionCreateParamsNonStreaming | ChatCompletionCreateParamsStreaming;

const FALLBACK_PREFIX = '只输出一个满足以下 JSON Schema 的 JSON 对象（顶层必须是对象），不要 Markdown 代码块或额外说明。\n';

function withJsonObject(params: AnyParams, schema: z.ZodType): AnyParams {
  return {
    ...params,
    messages: [
      ...params.messages,
      { role: 'system', content: `${FALLBACK_PREFIX}${JSON.stringify(z.toJSONSchema(schema))}` },
    ],
    response_format: { type: 'json_object' },
  } as AnyParams;
}

type CallOutcome<T> =
  | { ok: true; data: T; usage: TokenUsage }
  | { ok: false; raw: string; error: z.ZodError | SyntaxError; usage: TokenUsage };

function correctionPrompt(error: z.ZodError | SyntaxError): string {
  if (error instanceof z.ZodError) {
    const issues = error.issues.map((issue) => {
      const path = issue.path.length > 0 ? issue.path.join('.') : '(root)';
      const limit = 'maximum' in issue
        ? `（上限 ${issue.maximum}）`
        : 'minimum' in issue
          ? `（下限 ${issue.minimum}）`
          : '';
      return `- ${path}: ${issue.message}${limit}`;
    });
    return [
      '上一次输出没有通过内容校验：',
      ...issues,
      '请修正以上字段，只返回修正后的完整 JSON 对象，不要 Markdown 代码块或额外说明；必须满足给定 JSON Schema。',
    ].join('\n');
  }
  return '上一次输出不是合法的 JSON。请只返回修正后的完整 JSON 对象，不要 Markdown 代码块或额外说明；必须满足给定 JSON Schema。';
}

function correctionParams(params: AnyParams, raw: string, error: z.ZodError | SyntaxError): AnyParams {
  return {
    ...params,
    messages: [
      ...params.messages,
      { role: 'assistant', content: raw },
      { role: 'user', content: correctionPrompt(error) },
    ],
  } as AnyParams;
}

export class OpenAIModelClient implements ModelClient {
  readonly requiresKey = true;
  private readonly client: OpenAI;

  constructor(options: { apiKey?: string; baseURL?: string; fetch?: typeof fetch } = {}) {
    this.client = new OpenAI({
      apiKey: options.apiKey ?? process.env.OPENAI_API_KEY ?? '',
      baseURL: options.baseURL ?? baseUrl(),
      maxRetries: MAX_RETRIES,
      ...(options.fetch ? { fetch: options.fetch } : {}),
    });
  }

  async classify(input: ClassifyInput, options?: ModelCallOptions): Promise<ModelResult<ClassifyOutput>> {
    return this.request(classifySchema, classifyRequest(input, options?.modelId), false);
  }

  async distill(input: DistillInput, options?: ModelCallOptions): Promise<ModelResult<DistillOutput>> {
    return this.request(distillSchema, distillRequest(input, options?.modelId), true);
  }

  async followup(input: FollowupInput, options?: ModelCallOptions): Promise<ModelResult<FollowupOutput>> {
    return this.request(followupSchema, followupRequest(input, options?.modelId), false);
  }

  async lesson(input: LessonInput, options?: ModelCallOptions): Promise<ModelResult<LessonOutput>> {
    return this.request(lessonSchema, lessonRequest(input, options?.modelId), false);
  }

  private async request<T>(schema: z.ZodType<T>, params: AnyParams, stream: boolean): Promise<ModelResult<T>> {
    let primary: CallOutcome<T>;
    try {
      primary = await this.call(schema, params, stream);
    } catch (error) {
      if (!isFallbackWorthy(error)) throw asModelError(error);
      console.info('[model] json_schema unsupported; falling back to json_object');
      return this.fallback(schema, params, stream);
    }
    if (primary.ok) {
      console.info('[model] structured=json_schema');
      return { data: primary.data, usage: primary.usage };
    }
    console.info('[model] correction retry=json_schema');
    try {
      const corrected = await this.call(schema, correctionParams(params, primary.raw, primary.error), stream);
      if (corrected.ok) {
        console.info('[model] structured=json_schema');
        return { data: corrected.data, usage: addUsage(primary.usage, corrected.usage) };
      }
      throw corrected.error;
    } catch (error) {
      if (isFallbackWorthy(error)) {
        console.info('[model] json_schema unsupported; falling back to json_object');
        return this.fallback(schema, params, stream);
      }
      throw asModelError(error);
    }
  }

  private async fallback<T>(schema: z.ZodType<T>, params: AnyParams, stream: boolean): Promise<ModelResult<T>> {
    const fallbackParams = withJsonObject(params, schema);
    let last: unknown;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      let outcome: CallOutcome<T>;
      try {
        outcome = await this.call(schema, fallbackParams, stream);
      } catch (error) {
        last = error;
        if (!isFallbackWorthy(error)) throw asModelError(error);
        continue;
      }
      if (outcome.ok) {
        console.info('[model] structured=json_object');
        return { data: outcome.data, usage: outcome.usage };
      }
      console.info('[model] correction retry=json_object');
      try {
        const corrected = await this.call(schema, correctionParams(fallbackParams, outcome.raw, outcome.error), stream);
        if (corrected.ok) {
          console.info('[model] structured=json_object');
          return { data: corrected.data, usage: addUsage(outcome.usage, corrected.usage) };
        }
        throw corrected.error;
      } catch (error) {
        last = error;
        if (!isFallbackWorthy(error)) throw asModelError(error);
      }
    }
    throw asModelError(last);
  }

  private async call<T>(schema: z.ZodType<T>, params: AnyParams, stream: boolean): Promise<CallOutcome<T>> {
    let text: string;
    let usage: CompletionUsage | null | undefined;
    if (stream) {
      const response = await this.client.chat.completions.create(params as ChatCompletionCreateParamsStreaming);
      text = '';
      for await (const chunk of response as AsyncIterable<ChatCompletionChunk>) {
        text += chunk.choices[0]?.delta?.content ?? '';
        if (chunk.usage) usage = chunk.usage;
      }
    } else {
      const completion = await this.client.chat.completions.create(
        params as ChatCompletionCreateParamsNonStreaming,
      ) as ChatCompletion;
      text = completion.choices[0]?.message?.content ?? '';
      usage = completion.usage;
    }
    const tokenUsage = toUsage(usage);
    let parsed: unknown;
    try {
      parsed = parseJson(text);
    } catch (error) {
      if (error instanceof SyntaxError) return { ok: false, raw: text, error, usage: tokenUsage };
      throw error;
    }
    const result = schema.safeParse(parsed);
    if (!result.success) return { ok: false, raw: text, error: result.error, usage: tokenUsage };
    return { ok: true, data: result.data, usage: tokenUsage };
  }
}

export interface FakeModelOptions {
  fixtureDir?: string;
  classifyFixture?: 'classify-qa' | 'classify-article';
  distillFixture?: 'distill-qa' | 'distill-article' | 'distill-empty' | 'distill-mismatch';
  followupFixture?: 'followup';
  keepQuotes?: boolean;
  failOn?: 'classify' | 'distill' | 'followup' | 'lesson';
  failCode?: string;
}

export class FakeModelClient implements ModelClient {
  readonly requiresKey = false;
  private readonly dir: string;
  private readonly options: FakeModelOptions;

  constructor(options: FakeModelOptions = {}) {
    this.options = options;
    this.dir = options.fixtureDir ?? join(process.cwd(), 'test/fixtures/model');
  }

  private read<T>(name: string): T {
    return JSON.parse(readFileSync(join(this.dir, `${name}.json`), 'utf8')) as T;
  }

  private fail(step: 'classify' | 'distill' | 'followup' | 'lesson'): void {
    if (this.options.failOn === step) throw new ModelApiError(this.options.failCode ?? 'overloaded_error');
  }

  private async wait(): Promise<void> {
    const ms = Number(process.env.SHIXI_FAKE_MODEL_DELAY_MS ?? 0);
    if (ms > 0) await new Promise((resolve) => setTimeout(resolve, ms));
  }

  async classify(input: ClassifyInput, options?: ModelCallOptions): Promise<ModelResult<ClassifyOutput>> {
    void options;
    await this.wait();
    this.fail('classify');
    const fixture = this.options.classifyFixture
      ?? (/面试|题库|Redis/.test(`${input.title}${input.text.slice(0, 500)}`) ? 'classify-qa' : 'classify-article');
    const data = this.read<ClassifyOutput>(fixture);
    return { data, usage: this.usage(800, 120) };
  }

  async distill(input: DistillInput, options?: ModelCallOptions): Promise<ModelResult<DistillOutput>> {
    void options;
    await this.wait();
    this.fail('distill');
    const fixture = this.options.distillFixture ?? (input.material === 'qa' ? 'distill-qa' : 'distill-article');
    const sample = this.read<DistillOutput>(fixture);
    const compact = input.chunk.replace(/\s+/gu, ' ').trim();
    const cards = sample.cards.map((card, index) => ({
      ...card,
      quote: this.options.keepQuotes
        ? card.quote
        : compact.slice(Math.min(index * 20, Math.max(0, compact.length - 20)), Math.min(index * 20 + 60, compact.length)) || compact,
      sectionIdx: input.sectionIdx,
    }));
    return { data: { cards }, usage: this.usage(input.chunk.length + 500, 300 + cards.length * 80) };
  }

  async followup(input: FollowupInput, options?: ModelCallOptions): Promise<ModelResult<FollowupOutput>> {
    void options;
    await this.wait();
    this.fail('followup');
    const fixture = this.options.followupFixture ?? 'followup';
    const data = this.read<FollowupOutput>(fixture);
    return { data, usage: this.usage(input.text.length + 300, 220) };
  }

  async lesson(input: LessonInput, options?: ModelCallOptions): Promise<ModelResult<LessonOutput>> {
    void options;
    await this.wait();
    this.fail('lesson');
    const fixture = this.read<LessonOutput>('lesson');
    const groups = [0, 1, 2].map((group) => input.cards.filter((_, index) => index % 3 === group));
    const sections = groups.map((cards, index) => ({
      title: fixture.sections[index]?.title ?? `第 ${index + 1} 部分`,
      cardIds: cards.map((card) => card.id),
    })).filter((section) => section.cardIds.length > 0);
    while (sections.length < 3) {
      sections.push({ title: `补充 ${sections.length + 1}`, cardIds: [] });
    }
    const data = lessonSchema.parse({ summary: fixture.summary, sections });
    return { data, usage: this.usage(input.cards.length * 30 + 200, 180) };
  }

  private usage(inputTokens: number, outputTokens: number): TokenUsage {
    return {
      inputTokens,
      outputTokens,
      cacheCreationInputTokens: 0,
      cacheReadInputTokens: 0,
    };
  }
}

export const MODEL_LIST_TIMEOUT_MS = 10_000;

export interface ListAvailableModelsOptions {
  apiKey?: string;
  baseURL?: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

/** Request /models through the configured gateway and return non-empty IDs sorted lexicographically. */
export async function listAvailableModels(options: ListAvailableModelsOptions = {}): Promise<string[]> {
  const apiKey = (options.apiKey ?? process.env.OPENAI_API_KEY ?? '').trim();
  if (!apiKey) throw new ModelApiError('missingApiKey');
  const client = new OpenAI({
    apiKey,
    baseURL: options.baseURL ?? baseUrl(),
    maxRetries: 0,
    timeout: options.timeoutMs ?? MODEL_LIST_TIMEOUT_MS,
    ...(options.fetch ? { fetch: options.fetch } : {}),
  });
  const page = await client.models.list();
  const ids = new Set<string>();
  for (const model of page.data ?? []) {
    const id = typeof model?.id === 'string' ? model.id.trim() : '';
    if (id) ids.add(id);
  }
  return [...ids].sort();
}

export function createModelClient(): ModelClient {
  if (process.env.SHIXI_FAKE_MODEL === '1') return new FakeModelClient();
  return new OpenAIModelClient();
}