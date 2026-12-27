import { expect, it, vi } from 'vitest';
import { initializeReviewBrowser } from './review-browser-client';

it('can use the browser-persisted identity without Web Locks', async () => {
  const token = '33e8214f-66ca-4b7a-a03f-72aaad241e7b';
  const bootstrap = vi.fn(async () => 'confirmed round');
  await expect(initializeReviewBrowser(bootstrap, async () => token))
    .resolves.toBe('confirmed round');
  expect(bootstrap).toHaveBeenCalledExactlyOnceWith(token);
});

it('holds the same-origin Web Lock around a cookied bootstrap when IndexedDB is blocked', async () => {
  let locked = false;
  const request = vi.fn(async (_name: string, run: () => Promise<unknown>) => {
    locked = true;
    try {
      return await run();
    } finally {
      locked = false;
    }
  }) as unknown as LockManager['request'];
  const bootstrap = vi.fn(async () => {
    expect(locked).toBe(true);
    return 'confirmed round';
  });
  const read = vi.fn(async () => { throw new Error('browser denied opening DB'); });
  await expect(initializeReviewBrowser(bootstrap, read, { request })).resolves.toBe('confirmed round');
  expect(bootstrap).toHaveBeenCalledExactlyOnceWith(null);
  expect(request).toHaveBeenCalledWith('shixi-review-browser-bootstrap', expect.any(Function));
  expect(locked).toBe(false);
});

it('never mints from the server without either durable origin data or browser locking', async () => {
  const bootstrap = vi.fn(async () => 'should not issue an identity');
  const read = vi.fn(async () => { throw new Error('browser denied opening DB'); });
  await expect(initializeReviewBrowser(bootstrap, read)).rejects.toThrow('review browser storage unavailable');
  expect(bootstrap).not.toHaveBeenCalled();
});

it('serializes a delayed cookie-only fallback with a competing successful IndexedDB bootstrap', async () => {
  const token = '33e8214f-66ca-4b7a-a03f-72aaad241e7b';
  const lateResponse = Promise.withResolvers<void>();
  const fallbackStarted = Promise.withResolvers<void>();
  let browserCookie: string | null = null;
  let occupied: Promise<unknown> = Promise.resolve();
  const request = vi.fn((_name: string, run: () => Promise<unknown>) => {
    const next = occupied.then(run);
    occupied = next.catch(() => undefined);
    return next;
  }) as unknown as LockManager['request'];
  const fallbackBootstrap = vi.fn(async () => {
    fallbackStarted.resolve();
    await lateResponse.promise;
    browserCookie = 'existing-fallback-identity';
    return browserCookie;
  });
  const normalBootstrap = vi.fn(async (identity: string | null) => {
    browserCookie ??= identity;
    return browserCookie;
  });

  const fallback = initializeReviewBrowser(fallbackBootstrap, async () => { throw new Error('blocked'); }, { request });
  await fallbackStarted.promise;
  const normal = initializeReviewBrowser(normalBootstrap, async () => token, { request });
  await new Promise((resolve) => setTimeout(resolve, 0));
  try {
    expect(normalBootstrap).not.toHaveBeenCalled();
  } finally {
    lateResponse.resolve();
  }
  expect(await fallback).toBe('existing-fallback-identity');
  expect(await normal).toBe('existing-fallback-identity');
  expect(normalBootstrap).toHaveBeenCalledExactlyOnceWith(token);
  expect(request).toHaveBeenCalledTimes(2);
});
