// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SearchHit } from '@/lib/search/types';

const { searchCards, ensureStartup } = vi.hoisted(() => ({ searchCards: vi.fn(), ensureStartup: vi.fn() }));
vi.mock('@/lib/db/search-repo', () => ({ searchCards }));
vi.mock('@/lib/view/live', () => ({ ensureStartup }));

import { POST, runtime } from './route';

const sampleHit: SearchHit = {
  cardId: 'card-1',
  sourceId: 'source-1',
  sourceTitle: 'Redis cache notes',
  sourceKind: 'web',
  sourceImportedAt: '2026-12-01T00:00:00.000Z',
  title: 'How to stop cache penetration',
  excerpt: 'A bloom filter blocks missing keys',
  answerTab: 'one',
};

function request(body: unknown): Request {
  return new Request('http://localhost/api/search', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

afterEach(() => {
  searchCards.mockReset();
});

describe('IF-01 POST /api/search', () => {
  it('IF-01 uses the node runtime and returns hits with no-store', async () => {
    expect(runtime).toBe('nodejs');
    searchCards.mockReturnValue([sampleHit]);
    const response = await POST(request({ query: 'cache' }));
    expect(response.status).toBe(200);
    expect(ensureStartup).toHaveBeenCalledTimes(1);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({ hits: [sampleHit] });
    expect(searchCards).toHaveBeenCalledTimes(1);
    expect(searchCards).toHaveBeenCalledWith('cache');
  });

  it('IF-01 accepts up to 180 UTF-16 units and passes the query unchanged', async () => {
    const max = 'a'.repeat(180);
    searchCards.mockReturnValue([]);
    const accepted = await POST(request({ query: max }));
    expect(accepted.status).toBe(200);
    expect(searchCards).toHaveBeenCalledWith(max);

    searchCards.mockClear();
    const emoji = '\ud83d\ude00'.repeat(90);
    expect(emoji.length).toBe(180);
    const surrogate = await POST(request({ query: emoji }));
    expect(surrogate.status).toBe(200);
    expect(searchCards).toHaveBeenCalledWith(emoji);
  });

  it('IF-01 returns 200 with no hits for blank queries without searching', async () => {
    for (const query of ['', '   ', '\t\n\u3000\u00a0']) {
      const response = await POST(request({ query }));
      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(await response.json()).toEqual({ hits: [] });
    }
    expect(searchCards).not.toHaveBeenCalled();
  });

  it('IF-01 rejects malformed shapes and overlong queries with a stable 400', async () => {
    const invalidBodies: unknown[] = [
      null,
      [],
      {},
      { query: 123 },
      { query: null },
      { query: 'a'.repeat(181) },
      { query: '\ud83d\ude00'.repeat(91) },
    ];
    for (const body of invalidBodies) {
      const response = await POST(request(body));
      expect(response.status).toBe(400);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(await response.json()).toEqual({ error: 'invalidQuery' });
    }
    const badJson = await POST(new Request('http://localhost/api/search', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"query":',
    }));
    expect(badJson.status).toBe(400);
    expect(await badJson.json()).toEqual({ error: 'invalidQuery' });
    expect(searchCards).not.toHaveBeenCalled();
  });

  it('IF-01 returns a sanitized 500 without echoing query, content, SQL or stack', async () => {
    const secretQuery = 'secret-query';
    searchCards.mockImplementation(() => {
      throw new Error(`SQLITE_ERROR: no such table card_search_fts near "${secretQuery}" select * from cards`);
    });
    const response = await POST(request({ query: secretQuery }));
    expect(response.status).toBe(500);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const body = await response.json();
    expect(body).toEqual({ error: 'searchFailed' });
    const raw = JSON.stringify(body);
    expect(raw).not.toContain(secretQuery);
    expect(raw).not.toContain('SQLITE');
    expect(raw).not.toContain('card_search_fts');
    expect(raw).not.toContain('select');
    expect(raw).not.toContain('stack');
    expect(searchCards).toHaveBeenCalledWith(secretQuery);
  });
});
