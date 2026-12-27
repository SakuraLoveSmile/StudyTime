import { beforeEach, describe, expect, it, vi } from 'vitest';

const run = vi.hoisted(() => ({ executeFollowup: vi.fn() }));
vi.mock('@/lib/distill/followup', () => ({ executeFollowup: run.executeFollowup }));
import { POST } from './route';

function post(body: unknown): Promise<Response> {
  return POST(new Request('http://localhost/api/followups', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  }));
}

beforeEach(() => {
  run.executeFollowup.mockReset();
});

describe('POST /api/followups', () => {
  it('calls executeFollowup with trimmed ids and returns its result', async () => {
    run.executeFollowup.mockResolvedValue({ state: 'added' });
    const response = await post({ sourceId: ' source-1 ', cardId: ' card-1 ', question: ' why? ' });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ state: 'added' });
    expect(run.executeFollowup).toHaveBeenCalledWith('source-1', 'card-1', ' why? ');
  });

  it('passes through a failed result', async () => {
    run.executeFollowup.mockResolvedValue({ state: 'failed', reason: 'noKey' });
    const response = await post({ sourceId: 'source-1', cardId: 'card-1', question: 'why?' });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ state: 'failed', reason: 'noKey' });
  });

  it('rejects malformed bodies', async () => {
    const response = await POST(new Request('http://localhost/api/followups', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: 'not json',
    }));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ state: 'failed', reason: 'unexpected' });
    expect(run.executeFollowup).not.toHaveBeenCalled();
  });

  it.each([
    {},
    { sourceId: 's', cardId: 'c' },
    { sourceId: 1, cardId: 'c', question: 'q' },
  ])('rejects invalid JSON bodies', async (body) => {
    const response = await post(body);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ state: 'failed', reason: 'unexpected' });
    expect(run.executeFollowup).not.toHaveBeenCalled();
  });

  it('turns a thrown error into the old failed shape and status 200', async () => {
    run.executeFollowup.mockRejectedValue(new Error('boom'));
    const response = await post({ sourceId: 's', cardId: 'c', question: 'q' });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ state: 'failed', reason: 'unexpected' });
  });
});
