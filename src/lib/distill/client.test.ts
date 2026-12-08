// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { findQuote } from '@/lib/ingest/normalize';
import {
  FakeModelClient,
  OpenAIModelClient,
  classifyRequest,
  distillRequest,
  lessonRequest,
} from './client';
import { baseUrl, DEFAULT_BASE_URL, DEFAULT_MODEL, modelId } from './model';

const sections = [{ idx: 1, title: '基础' }, { idx: 2, title: '持久化' }];

interface TestUsage { prompt: number; completion: number; cached?: number }

function completionResponse(content: string, usage: TestUsage): Response {
  return new Response(JSON.stringify({
    id: 'chatcmpl-test', object: 'chat.completion', created: 1, model: 'group/token-plan',
    choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content } }],
    usage: {
      prompt_tokens: usage.prompt,
      completion_tokens: usage.completion,
      total_tokens: usage.prompt + usage.completion,
      prompt_tokens_details: { cached_tokens: usage.cached ?? 0 },
    },
  }), { status: 200, headers: { 'content-type': 'application/json' } });
}

function streamResponse(content: string, usage: TestUsage): Response {
  const events = [
    { id: 'chatcmpl-stream', object: 'chat.completion.chunk', created: 1, model: 'group/token-plan', choices: [{ index: 0, delta: { role: 'assistant', content: '' } }] },
    { id: 'chatcmpl-stream', object: 'chat.completion.chunk', created: 1, model: 'group/token-plan', choices: [{ index: 0, delta: { content } }] },
    {
      id: 'chatcmpl-stream', object: 'chat.completion.chunk', created: 1, model: 'group/token-plan', choices: [],
      usage: {
        prompt_tokens: usage.prompt,
        completion_tokens: usage.completion,
        total_tokens: usage.prompt + usage.completion,
        prompt_tokens_details: { cached_tokens: usage.cached ?? 0 },
      },
    },
  ];
  return new Response(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('') + 'data: [DONE]\n\n',
    { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

describe('OpenAI-compatible model request contracts', () => {
  it('reads the endpoint and model from environment variables with Magpie defaults', () => {
    const saved = { base: process.env.OPENAI_BASE_URL, model: process.env.SHIXI_MODEL };
    delete process.env.OPENAI_BASE_URL;
    delete process.env.SHIXI_MODEL;
    expect(baseUrl()).toBe(DEFAULT_BASE_URL);
    expect(DEFAULT_BASE_URL).toBe('http://127.0.0.1:3425/v1');
    expect(modelId()).toBe(DEFAULT_MODEL);
    expect(DEFAULT_MODEL).toBe('group/token-plan');
    process.env.OPENAI_BASE_URL = 'http://gateway.test/v1';
    process.env.SHIXI_MODEL = 'auto/qwen4-max';
    expect(baseUrl()).toBe('http://gateway.test/v1');
    expect(modelId()).toBe('auto/qwen4-max');
    if (saved.base === undefined) delete process.env.OPENAI_BASE_URL;
    else process.env.OPENAI_BASE_URL = saved.base;
    if (saved.model === undefined) delete process.env.SHIXI_MODEL;
    else process.env.SHIXI_MODEL = saved.model;
  });

  it('builds chat-completions requests with json_schema and no Anthropic-only fields', () => {
    process.env.SHIXI_MODEL = 'group/token-plan';
    const request = classifyRequest({ title: 'Redis', text: '正文'.repeat(100) }) as unknown as Record<string, unknown>;
    expect(request.model).toBe('group/token-plan');
    expect(request.max_tokens).toBe(2000);
    expect(request.thinking).toBeUndefined();
    expect(request.cache_control).toBeUndefined();
    expect(request.citations).toBeUndefined();
    const messages = request.messages as { role: string; content: string }[];
    expect(messages.map((message) => message.role)).toEqual(['system', 'user']);
    const format = request.response_format as { type: string; json_schema?: { name: string } };
    expect(format.type).toBe('json_schema');
    expect(format.json_schema?.name).toBeTruthy();
    delete process.env.SHIXI_MODEL;
  });

  it('builds a streaming distill request with 16k max tokens and a source prefix message', () => {
    const request = distillRequest({
      title: 'Redis', sections, sectionIdx: 1, sectionTitle: '基础',
      chunk: 'Redis 是内存数据库。', material: 'qa', target: 4,
    }) as unknown as Record<string, unknown>;
    expect(request.stream).toBe(true);
    expect(request.max_tokens).toBe(16000);
    const messages = request.messages as { role: string; content: string }[];
    expect(messages[1]!.content).toContain('基础');
    expect(messages[1]!.content).toContain('Redis 是内存数据库');
  });

  it('builds a 4k lesson request', () => {
    const request = lessonRequest({ title: 'Redis', sections, cards: [{ id: 'c1', q: '问题' }] }) as unknown as Record<string, unknown>;
    expect(request.max_tokens).toBe(4000);
    expect((request.response_format as { type: string }).type).toBe('json_schema');
  });

  it('sends the assembled chat body through a fake fetch and maps usage', async () => {
    let body: Record<string, unknown> | undefined;
    const fakeFetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(JSON.stringify({
        id: 'chatcmpl-test', object: 'chat.completion', created: 1, model: 'group/token-plan',
        choices: [{
          index: 0, finish_reason: 'stop',
          message: { role: 'assistant', content: JSON.stringify({ material: 'qa', deckName: 'Redis', questionCount: 3 }) },
        }],
        usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15, prompt_tokens_details: { cached_tokens: 1 } },
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;
    const client = new OpenAIModelClient({ apiKey: 'local', baseURL: 'http://127.0.0.1:3425/v1', fetch: fakeFetch });
    const result = await client.classify({ title: 'Redis', text: '正文' });
    expect(result.data).toEqual({ material: 'qa', deckName: 'Redis', questionCount: 3 });
    expect(result.usage).toEqual({ inputTokens: 9, outputTokens: 5, cacheCreationInputTokens: 0, cacheReadInputTokens: 1 });
    expect(body!.model).toBe('group/token-plan');
    expect((body!.response_format as { type: string }).type).toBe('json_schema');
    expect(body!.thinking).toBeUndefined();
  });

  it('collects a streamed distill completion and its usage', async () => {
    const events = [
      { id: 'chatcmpl-stream', object: 'chat.completion.chunk', created: 1, model: 'group/token-plan', choices: [{ index: 0, delta: { role: 'assistant', content: '' } }] },
      { id: 'chatcmpl-stream', object: 'chat.completion.chunk', created: 1, model: 'group/token-plan', choices: [{ index: 0, delta: { content: '{\"cards\":[]}' } }] },
      { id: 'chatcmpl-stream', object: 'chat.completion.chunk', created: 1, model: 'group/token-plan', choices: [], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } },
    ];
    const sse = events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('') + 'data: [DONE]\n\n';
    const fakeFetch = (async () => new Response(sse, { status: 200, headers: { 'content-type': 'text/event-stream' } })) as typeof fetch;
    const client = new OpenAIModelClient({ apiKey: 'local', baseURL: 'http://127.0.0.1:3425/v1', fetch: fakeFetch });
    const result = await client.distill({
      title: 'Redis', sections, sectionIdx: 1, sectionTitle: '基础', chunk: '正文', material: 'qa', target: 1,
    });
    expect(result.data.cards).toEqual([]);
    expect(result.usage).toEqual({ inputTokens: 10, outputTokens: 5, cacheCreationInputTokens: 0, cacheReadInputTokens: 0 });
  });

  it('maps cached and cache-write usage without double-charging input tokens', async () => {
    const fakeFetch = (async () => new Response(JSON.stringify({
      id: 'chatcmpl-test', object: 'chat.completion', created: 1, model: 'group/token-plan',
      choices: [{
        index: 0, finish_reason: 'stop',
        message: { role: 'assistant', content: JSON.stringify({ material: 'article', deckName: '网络', questionCount: 0 }) },
      }],
      usage: {
        prompt_tokens: 20, completion_tokens: 7, total_tokens: 27,
        prompt_tokens_details: { cached_tokens: 5, cache_write_tokens: 4 },
      },
    }), { status: 200, headers: { 'content-type': 'application/json' } })) as typeof fetch;
    const client = new OpenAIModelClient({ apiKey: 'local', baseURL: 'http://127.0.0.1:3425/v1', fetch: fakeFetch });
    const result = await client.classify({ title: '网络', text: '正文' });
    expect(result.usage).toEqual({ inputTokens: 15, outputTokens: 7, cacheCreationInputTokens: 4, cacheReadInputTokens: 5 });
  });

  it('clamps input tokens at zero when cached tokens exceed prompt tokens', async () => {
    const fakeFetch = (async () => new Response(JSON.stringify({
      id: 'chatcmpl-test', object: 'chat.completion', created: 1, model: 'group/token-plan',
      choices: [{
        index: 0, finish_reason: 'stop',
        message: { role: 'assistant', content: JSON.stringify({ material: 'article', deckName: '网络', questionCount: 0 }) },
      }],
      usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5, prompt_tokens_details: { cached_tokens: 5 } },
    }), { status: 200, headers: { 'content-type': 'application/json' } })) as typeof fetch;
    const client = new OpenAIModelClient({ apiKey: 'local', baseURL: 'http://127.0.0.1:3425/v1', fetch: fakeFetch });
    const result = await client.classify({ title: '网络', text: '正文' });
    expect(result.usage).toEqual({ inputTokens: 0, outputTokens: 2, cacheCreationInputTokens: 0, cacheReadInputTokens: 5 });
  });

  it.each([400, 422])('falls back to json_object + a schema-bearing prompt when json_schema returns %i', async (status) => {
    const bodies: Record<string, unknown>[] = [];
    const fakeFetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      bodies.push(body);
      if (bodies.length === 1) {
        expect((body.response_format as { type?: string }).type).toBe('json_schema');
        return new Response(JSON.stringify({ error: { message: 'response_format json_schema is not supported', type: 'invalid_request_error' } }),
          { status, headers: { 'content-type': 'application/json' } });
      }
      expect((body.response_format as { type?: string }).type).toBe('json_object');
      const messages = body.messages as { role: string; content: string }[];
      expect(messages.map((message) => message.role)).toEqual(['system', 'user', 'system']);
      const instruction = messages[2]!.content;
      expect(instruction).toContain('"material"');
      expect(instruction).toContain('"deckName"');
      expect(instruction).toContain('"maxLength":12');
      expect(instruction).toContain('"questionCount"');
      return new Response(JSON.stringify({
        id: 'chatcmpl-test', object: 'chat.completion', created: 1, model: 'group/token-plan',
        choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: JSON.stringify({ material: 'article', deckName: '网络', questionCount: 0 }) } }],
        usage: { prompt_tokens: 12, completion_tokens: 6, total_tokens: 18 },
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;
    const client = new OpenAIModelClient({ apiKey: 'local', baseURL: 'http://127.0.0.1:3425/v1', fetch: fakeFetch });
    const result = await client.classify({ title: '网络', text: '正文' });
    expect(result.data.material).toBe('article');
    expect(bodies).toHaveLength(2);
  });

  it('includes the distill wrapper and field limits in the json_object fallback prompt', async () => {
    let calls = 0;
    const fakeFetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      calls += 1;
      const body = JSON.parse(String(init?.body)) as {
        response_format?: { type?: string };
        messages: { role: string; content: string }[];
      };
      if (calls === 1) {
        expect(body.response_format?.type).toBe('json_schema');
        return new Response(JSON.stringify({ error: { message: 'json_schema is not supported', type: 'invalid_request_error' } }),
          { status: 400, headers: { 'content-type': 'application/json' } });
      }
      expect(body.response_format?.type).toBe('json_object');
      const instruction = body.messages.at(-1)!.content;
      expect(instruction).toContain('"cards"');
      expect(instruction).toContain('"maxLength":120');
      expect(instruction).toContain('"minItems":3');
      expect(instruction).toContain('"maxLength":40');
      expect(instruction).toContain('"maxLength":200');
      expect(instruction).toContain('"maxItems":3');
      expect(instruction).toContain('"maxLength":120');
      expect(instruction).toContain('"sectionIdx"');
      expect(instruction).toContain('"fact"');
      const events = [
        { id: 'chatcmpl-stream', object: 'chat.completion.chunk', created: 1, model: 'group/token-plan', choices: [{ index: 0, delta: { content: '{"cards":[]}' } }] },
        { id: 'chatcmpl-stream', object: 'chat.completion.chunk', created: 1, model: 'group/token-plan', choices: [], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } },
      ];
      const sse = events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('') + 'data: [DONE]\n\n';
      return new Response(sse, { status: 200, headers: { 'content-type': 'text/event-stream' } });
    }) as typeof fetch;
    const client = new OpenAIModelClient({ apiKey: 'local', baseURL: 'http://127.0.0.1:3425/v1', fetch: fakeFetch });
    const result = await client.distill({
      title: 'Redis', sections, sectionIdx: 1, sectionTitle: '基础', chunk: '正文', material: 'qa', target: 1,
    });
    expect(result.data.cards).toEqual([]);
    expect(calls).toBe(2);
  });

  it('retries once with the raw output and field errors when schema validation fails', async () => {
    const raw = JSON.stringify({ material: 'qa', deckName: 'Redis' });
    const bodies: Record<string, unknown>[] = [];
    const fakeFetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      bodies.push(body);
      if (bodies.length === 1) return completionResponse(raw, { prompt: 10, completion: 5, cached: 1 });
      return completionResponse(
        JSON.stringify({ material: 'qa', deckName: 'Redis', questionCount: 3 }),
        { prompt: 12, completion: 6, cached: 2 },
      );
    }) as typeof fetch;
    const client = new OpenAIModelClient({ apiKey: 'local', baseURL: 'http://127.0.0.1:3425/v1', fetch: fakeFetch });
    const result = await client.classify({ title: 'Redis', text: '正文' });
    expect(result.data.questionCount).toBe(3);
    expect(bodies).toHaveLength(2);
    expect((bodies[1]!.response_format as { type?: string }).type).toBe('json_schema');
    const messages = bodies[1]!.messages as { role: string; content: string }[];
    expect(messages.map((message) => message.role)).toEqual(['system', 'user', 'assistant', 'user']);
    expect(messages[2]!.content).toBe(raw);
    expect(messages[3]!.content).toContain('questionCount');
    expect(result.usage).toEqual({ inputTokens: 19, outputTokens: 11, cacheCreationInputTokens: 0, cacheReadInputTokens: 3 });
  });

  it('lists the over-limit field and its limit in the correction prompt', async () => {
    const raw = JSON.stringify({ material: 'qa', deckName: '一二三四五六七八九十一二三', questionCount: 1 });
    const bodies: Record<string, unknown>[] = [];
    const fakeFetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      bodies.push(body);
      if (bodies.length === 1) return completionResponse(raw, { prompt: 10, completion: 5 });
      return completionResponse(
        JSON.stringify({ material: 'qa', deckName: 'Redis', questionCount: 1 }),
        { prompt: 12, completion: 6 },
      );
    }) as typeof fetch;
    const client = new OpenAIModelClient({ apiKey: 'local', baseURL: 'http://127.0.0.1:3425/v1', fetch: fakeFetch });
    const result = await client.classify({ title: 'Redis', text: '正文' });
    expect(result.data.deckName).toBe('Redis');
    expect(bodies).toHaveLength(2);
    const messages = bodies[1]!.messages as { role: string; content: string }[];
    expect(messages[3]!.content).toContain('deckName');
    expect(messages[3]!.content).toContain('12');
  });

  it('uses a plain invalid-JSON correction prompt and keeps json_schema', async () => {
    const bodies: Record<string, unknown>[] = [];
    const fakeFetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      bodies.push(body);
      if (bodies.length === 1) return completionResponse('{not json', { prompt: 10, completion: 5 });
      return completionResponse(
        JSON.stringify({ material: 'qa', deckName: 'Redis', questionCount: 1 }),
        { prompt: 12, completion: 6 },
      );
    }) as typeof fetch;
    const client = new OpenAIModelClient({ apiKey: 'local', baseURL: 'http://127.0.0.1:3425/v1', fetch: fakeFetch });
    const result = await client.classify({ title: 'Redis', text: '正文' });
    expect(result.data.questionCount).toBe(1);
    expect(bodies).toHaveLength(2);
    expect((bodies[1]!.response_format as { type?: string }).type).toBe('json_schema');
    const messages = bodies[1]!.messages as { role: string; content: string }[];
    expect(messages[3]!.content).toContain('不是合法的 JSON');
    expect(result.usage).toEqual({ inputTokens: 22, outputTokens: 11, cacheCreationInputTokens: 0, cacheReadInputTokens: 0 });
  });

  it('retries a streamed distill once and sums both usages', async () => {
    const raw = JSON.stringify({
      cards: [{
        q: '问题', one: 'x'.repeat(121), pts: ['甲', '乙', '丙'], deep: '说明',
        followups: [], difficulty: 1, kind: 'fact', quote: '引用', sectionIdx: 1,
      }],
    });
    const bodies: Record<string, unknown>[] = [];
    const fakeFetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      bodies.push(body);
      if (bodies.length === 1) return streamResponse(raw, { prompt: 100, completion: 50 });
      return streamResponse(JSON.stringify({
        cards: [{
          q: '问题', one: '短答案', pts: ['甲', '乙', '丙'], deep: '说明',
          followups: [], difficulty: 1, kind: 'fact', quote: '引用', sectionIdx: 1,
        }],
      }), { prompt: 120, completion: 60 });
    }) as typeof fetch;
    const client = new OpenAIModelClient({ apiKey: 'local', baseURL: 'http://127.0.0.1:3425/v1', fetch: fakeFetch });
    const result = await client.distill({
      title: 'Redis', sections, sectionIdx: 1, sectionTitle: '基础', chunk: '正文', material: 'article', target: 1,
    });
    expect(result.data.cards[0]!.one).toBe('短答案');
    expect(bodies).toHaveLength(2);
    expect((bodies[1]!.response_format as { type?: string }).type).toBe('json_schema');
    expect(bodies[1]!.stream).toBe(true);
    const messages = bodies[1]!.messages as { role: string; content: string }[];
    expect(messages.map((message) => message.role)).toEqual(['system', 'user', 'assistant', 'user']);
    expect(messages[2]!.content).toBe(raw);
    expect(messages[3]!.content).toContain('cards.0.one');
    expect(messages[3]!.content).toContain('120');
    expect(result.usage).toEqual({ inputTokens: 220, outputTokens: 110, cacheCreationInputTokens: 0, cacheReadInputTokens: 0 });
  });

  it('stops after one correction retry when content is still invalid', async () => {
    const raw = JSON.stringify({ material: 'qa', deckName: 'Redis' });
    const bodies: Record<string, unknown>[] = [];
    const fakeFetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      bodies.push(body);
      return completionResponse(raw, { prompt: 10, completion: 5 });
    }) as typeof fetch;
    const client = new OpenAIModelClient({ apiKey: 'local', baseURL: 'http://127.0.0.1:3425/v1', fetch: fakeFetch });
    await expect(client.classify({ title: 'Redis', text: '正文' })).rejects.toMatchObject({
      name: 'ModelApiError',
      code: 'ZodError',
    });
    expect(bodies).toHaveLength(2);
    expect((bodies[1]!.response_format as { type?: string }).type).toBe('json_schema');
  });

  it('retries content once in the json_object fallback path', async () => {
    const fallbackRaw = JSON.stringify({ material: 'qa', deckName: '网络' });
    const bodies: Record<string, unknown>[] = [];
    const fakeFetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      bodies.push(body);
      if (bodies.length === 1) {
        expect((body.response_format as { type?: string }).type).toBe('json_schema');
        return new Response(JSON.stringify({ error: { message: 'json_schema unsupported', type: 'invalid_request_error' } }),
          { status: 400, headers: { 'content-type': 'application/json' } });
      }
      expect((body.response_format as { type?: string }).type).toBe('json_object');
      if (bodies.length === 2) return completionResponse(fallbackRaw, { prompt: 10, completion: 5, cached: 1 });
      return completionResponse(
        JSON.stringify({ material: 'qa', deckName: '网络', questionCount: 0 }),
        { prompt: 12, completion: 6, cached: 2 },
      );
    }) as typeof fetch;
    const client = new OpenAIModelClient({ apiKey: 'local', baseURL: 'http://127.0.0.1:3425/v1', fetch: fakeFetch });
    const result = await client.classify({ title: '网络', text: '正文' });
    expect(result.data.material).toBe('qa');
    expect(bodies).toHaveLength(3);
    const messages = bodies[2]!.messages as { role: string; content: string }[];
    expect(messages.map((message) => message.role)).toEqual(['system', 'user', 'system', 'assistant', 'user']);
    expect(messages[3]!.content).toBe(fallbackRaw);
    expect(messages[4]!.content).toContain('questionCount');
    expect(result.usage).toEqual({ inputTokens: 19, outputTokens: 11, cacheCreationInputTokens: 0, cacheReadInputTokens: 3 });
  });

  it('stops after one correction retry in the json_object fallback path', async () => {
    const raw = JSON.stringify({ material: 'qa', deckName: '网络' });
    const bodies: Record<string, unknown>[] = [];
    const fakeFetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      bodies.push(body);
      if (bodies.length === 1) {
        return new Response(JSON.stringify({ error: { message: 'json_schema unsupported', type: 'invalid_request_error' } }),
          { status: 400, headers: { 'content-type': 'application/json' } });
      }
      return completionResponse(raw, { prompt: 10, completion: 5 });
    }) as typeof fetch;
    const client = new OpenAIModelClient({ apiKey: 'local', baseURL: 'http://127.0.0.1:3425/v1', fetch: fakeFetch });
    await expect(client.classify({ title: '网络', text: '正文' })).rejects.toMatchObject({
      name: 'ModelApiError',
      code: 'ZodError',
    });
    expect(bodies).toHaveLength(3);
  });
});

describe('fake model client', () => {
  it('returns fixture cards whose quotes exist in the chunk', async () => {
    const client = new FakeModelClient({
      fixtureDir: 'test/fixtures/model', classifyFixture: 'classify-qa', distillFixture: 'distill-qa',
    });
    const chunk = 'Redis 是内存键值数据库。RDB 是快照，AOF 是日志。缓存穿透要缓存空值。';
    const result = await client.distill({
      title: 'Redis', sections, sectionIdx: 2, sectionTitle: '持久化', chunk, material: 'qa', target: 3,
    });
    expect(result.data.cards.length).toBeGreaterThan(0);
    for (const card of result.data.cards) {
      expect(findQuote(chunk, card.quote).verified).toBe(true);
      expect(card.sectionIdx).toBe(2);
    }
  });

  it('can produce zero cards for the empty failure path', async () => {
    const client = new FakeModelClient({ fixtureDir: 'test/fixtures/model', distillFixture: 'distill-empty' });
    const result = await client.distill({
      title: '空', sections, sectionIdx: 1, sectionTitle: '基础', chunk: '正文', material: 'article', target: 1,
    });
    expect(result.data.cards).toEqual([]);
  });
});