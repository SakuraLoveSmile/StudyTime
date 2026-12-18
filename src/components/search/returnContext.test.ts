import { afterEach, describe, expect, it } from 'vitest';
import {
  isValidSearchToken,
  newSearchToken,
  readReturnContext,
  setActiveReturnToken,
  storeReturnContext,
  takePendingReturnToken,
} from './returnContext';

const TOKEN = 'search_context_token_0001';

afterEach(() => {
  window.sessionStorage.clear();
  window.history.replaceState(null, '', '/library');
});

describe('search return context', () => {
  it('validates opaque token syntax and generates valid random tokens', () => {
    expect(isValidSearchToken(TOKEN)).toBe(true);
    expect(isValidSearchToken('short')).toBe(false);
    expect(isValidSearchToken('<script>token</script>')).toBe(false);
    expect(isValidSearchToken(null)).toBe(false);
    const generated = newSearchToken();
    expect(isValidSearchToken(generated)).toBe(true);
    expect(newSearchToken()).not.toBe(generated);
  });

  it('stores, reads and consumes a tab return context via history state or active fallback', () => {
    storeReturnContext(TOKEN, {
      query: 'cache',
      targetSourceId: 's1',
      targetCardId: 'c1',
      filterSourceId: 's1',
      answerTab: 'pts',
      scrollY: 120,
    });
    expect(readReturnContext(TOKEN)).toMatchObject({
      query: 'cache',
      targetSourceId: 's1',
      targetCardId: 'c1',
      filterSourceId: 's1',
      answerTab: 'pts',
      scrollY: 120,
    });
    expect(takePendingReturnToken()).toBe(TOKEN);
    expect(takePendingReturnToken()).toBeNull();

    setActiveReturnToken(TOKEN);
    expect(takePendingReturnToken()).toBe(TOKEN);
    expect(takePendingReturnToken()).toBeNull();
    expect(readReturnContext('unknown_token_000002')).toBeNull();
  });

  it('keeps bounded history entries and rejects malformed or expired records', () => {
    for (let i = 0; i < 30; i += 1) {
      storeReturnContext(`search_context_token_${String(i).padStart(4, '0')}`, {
        query: 'q',
        targetSourceId: 's',
        targetCardId: 'c',
        filterSourceId: null,
        answerTab: 'one',
        scrollY: 0,
      });
    }
    const index = JSON.parse(window.sessionStorage.getItem('shixi.search.index') ?? '[]') as string[];
    expect(index.length).toBeLessThanOrEqual(24);
    expect(readReturnContext('search_context_token_0000')).toBeNull();
    expect(readReturnContext('search_context_token_0029')).not.toBeNull();

    window.sessionStorage.setItem('shixi.search.context.bad_token_000000000000', JSON.stringify({ query: '', savedAt: 1 }));
    expect(readReturnContext('bad_token_000000000000')).toBeNull();
    const expired = 'search_context_token_expired';
    window.sessionStorage.setItem(`shixi.search.context.${expired}`, JSON.stringify({
      query: 'q', targetSourceId: 's', targetCardId: 'c', filterSourceId: null,
      answerTab: 'one', scrollY: 0, savedAt: Date.now() - 24 * 60 * 60 * 1000,
    }));
    expect(readReturnContext(expired)).toBeNull();
  });
});
