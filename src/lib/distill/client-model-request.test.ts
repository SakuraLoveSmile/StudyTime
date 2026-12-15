// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { OpenAIModelClient } from './client';

describe('P1-04 model override in actual chat requests', () => {
  it('sends the resolved settings model ID in the chat-completions body', async () => {
    let body: Record<string, unknown> | undefined;
    const fakeFetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(JSON.stringify({
        id: 'chatcmpl-test', object: 'chat.completion', created: 1, model: 'auto/qwen4-max',
        choices: [{
          index: 0, finish_reason: 'stop',
          message: { role: 'assistant', content: JSON.stringify({ material: 'qa', deckName: 'Redis', questionCount: 3 }) },
        }],
        usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15, prompt_tokens_details: { cached_tokens: 0 } },
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;
    const client = new OpenAIModelClient({ apiKey: 'local', baseURL: 'http://127.0.0.1:3425/v1', fetch: fakeFetch });
    await client.classify({ title: 'Redis', text: '正文' }, { modelId: 'auto/qwen4-max' });
    expect(body?.model).toBe('auto/qwen4-max');
  });
});
