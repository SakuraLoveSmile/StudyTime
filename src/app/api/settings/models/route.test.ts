// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';

const { listAvailableModels } = vi.hoisted(() => ({ listAvailableModels: vi.fn() }));
vi.mock('@/lib/distill/client', () => ({ listAvailableModels }));

import { GET } from './route';

afterEach(() => {
  listAvailableModels.mockReset();
});

describe('P1-04 GET /api/settings/models', () => {
  it('returns the sorted model list', async () => {
    listAvailableModels.mockResolvedValue(['alpha/model', 'beta/model']);
    const response = await GET();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, models: ['alpha/model', 'beta/model'] });
    expect(listAvailableModels).toHaveBeenCalledTimes(1);
  });

  it('returns a sanitized 502 when the gateway fails', async () => {
    listAvailableModels.mockRejectedValue(new Error('connect ECONNREFUSED http://gateway.secret/v1 key=secret-key'));
    const response = await GET();
    expect(response.status).toBe(502);
    const body = await response.json();
    expect(body).toEqual({ ok: false, error: 'fetchFailed' });
    const raw = JSON.stringify(body);
    expect(raw).not.toContain('gateway.secret');
    expect(raw).not.toContain('secret-key');
    expect(raw).not.toContain('ECONNREFUSED');
    expect(raw).not.toContain('stack');
  });

  it('returns 502 on timeout or missing configuration', async () => {
    for (const error of [Object.assign(new Error('Request timed out.'), { name: 'APIConnectionTimeoutError' }), new Error('missing key')]) {
      listAvailableModels.mockRejectedValueOnce(error);
      const response = await GET();
      expect(response.status).toBe(502);
      expect(await response.json()).toEqual({ ok: false, error: 'fetchFailed' });
    }
  });
});
