import { describe, expect, it } from 'vitest';
import { costOf } from './pricing';

describe('gateway pricing', () => {
  it('uses the Magpie group/token-plan prices per million tokens', () => {
    expect(costOf('group/token-plan', {
      inputTokens: 1_000_000, outputTokens: 1_000_000, cacheCreationInputTokens: 0, cacheReadInputTokens: 1_000_000,
    })).toBeCloseTo(0.15 + 0.6 + 0.003, 6);
  });

  it('prices qwen4-max and returns 0 for an unknown gateway model', () => {
    expect(costOf('auto/qwen4-max', {
      inputTokens: 1_000_000, outputTokens: 1_000_000, cacheCreationInputTokens: 1_000_000, cacheReadInputTokens: 1_000_000,
    })).toBeCloseTo(1.5 + 4.5 + 1.875 + 0.075, 6);
    expect(costOf('unknown/model', {
      inputTokens: 1_000_000, outputTokens: 1_000_000, cacheCreationInputTokens: 0, cacheReadInputTokens: 0,
    })).toBe(0);
  });

  it('prices sub/gpt-6.2-sol with the gateway input, output, cache-write and cache-read rates', () => {
    expect(costOf('sub/gpt-6.2-sol', {
      inputTokens: 1_000_000, outputTokens: 1_000_000, cacheCreationInputTokens: 1_000_000, cacheReadInputTokens: 1_000_000,
    })).toBeCloseTo(2 + 10 + 2.5 + 0.1, 6);
  });
});