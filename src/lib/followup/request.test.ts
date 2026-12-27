import { afterEach, expect, it, vi } from 'vitest';
import { requestFollowupDraft } from './request';

afterEach(() => vi.unstubAllGlobals());

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

it('posts JSON to the follow-up route and returns its result', async () => {
  const fetchMock = vi.fn().mockResolvedValue(json({ state: 'added' }));
  vi.stubGlobal('fetch', fetchMock);
  await expect(requestFollowupDraft('source-1', 'card-1', 'why?')).resolves.toEqual({ state: 'added' });
  expect(fetchMock).toHaveBeenCalledWith('/api/followups', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ sourceId: 'source-1', cardId: 'card-1', question: 'why?' }),
  });
});

it.each([
  ['a non-OK response', () => new Response('no', { status: 500 })],
  ['an invalid JSON body', () => new Response('not json', { status: 200 })],
])('throws on %s so the chip maps it to a network failure', async (_label, response) => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response()));
  await expect(requestFollowupDraft('source-1', 'card-1', 'why?')).rejects.toThrow();
});
