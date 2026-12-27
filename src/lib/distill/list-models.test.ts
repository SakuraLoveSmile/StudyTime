// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { listAvailableModels } from './client';

const savedKey = process.env.OPENAI_API_KEY;

afterEach(() => {
  if (savedKey === undefined) delete process.env.OPENAI_API_KEY;
  else process.env.OPENAI_API_KEY = savedKey;
});

describe('P1-04 listAvailableModels', () => {
  it('requests /models and returns unique non-empty IDs in lexicographic order', async () => {
    let url = '';
    let method = '';
    const fakeFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      url = String(input);
      method = init?.method ?? '';
      return new Response(JSON.stringify({
        object: 'list',
        data: [
          { id: 'zeta/model', object: 'model' },
          { id: 'alpha/model', object: 'model' },
          { id: 'zeta/model', object: 'model' },
          { id: '   ', object: 'model' },
          { id: '', object: 'model' },
          { object: 'model' },
          { id: 'beta/model', object: 'model' },
        ],
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;
    const models = await listAvailableModels({
      apiKey: 'local',
      baseURL: 'http://gateway.test/v1',
      fetch: fakeFetch,
    });
    expect(models).toEqual(['alpha/model', 'beta/model', 'zeta/model']);
    expect(url).toBe('http://gateway.test/v1/models');
    expect(method).toBe('GET');
  });

  it('fails without a configured key before touching the network', async () => {
    delete process.env.OPENAI_API_KEY;
    let called = false;
    const fakeFetch = (async () => {
      called = true;
      return new Response('{}');
    }) as typeof fetch;
    await expect(listAvailableModels({ fetch: fakeFetch })).rejects.toMatchObject({ name: 'ModelApiError' });
    expect(called).toBe(false);
  });

  it('propagates upstream failures for the route to normalize', async () => {
    const fakeFetch = (async () => new Response('{}', { status: 500 })) as typeof fetch;
    await expect(listAvailableModels({
      apiKey: 'local',
      baseURL: 'http://gateway.test/v1',
      fetch: fakeFetch,
    })).rejects.toThrow();
  });
});
