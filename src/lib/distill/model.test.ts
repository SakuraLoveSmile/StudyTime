import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_MODEL, modelId, resolveModelId } from './model';

const saved = { model: process.env.SHIXI_MODEL };

afterEach(() => {
  if (saved.model === undefined) delete process.env.SHIXI_MODEL;
  else process.env.SHIXI_MODEL = saved.model;
});

describe('P1-04 model ID resolution', () => {
  it('prefers trimmed settings modelId over SHIXI_MODEL and the built-in default', () => {
    process.env.SHIXI_MODEL = 'auto/qwen4-max';
    expect(resolveModelId('  gemini-2.5-pro  ')).toBe('gemini-2.5-pro');
    expect(resolveModelId(null)).toBe('auto/qwen4-max');
    expect(resolveModelId('   ')).toBe('auto/qwen4-max');
    expect(resolveModelId(undefined)).toBe('auto/qwen4-max');
  });

  it('falls back from missing env to group/token-plan and keeps modelId() compatibility', () => {
    delete process.env.SHIXI_MODEL;
    expect(resolveModelId('auto/qwen4-max')).toBe('auto/qwen4-max');
    expect(resolveModelId(null)).toBe(DEFAULT_MODEL);
    expect(resolveModelId('   ')).toBe('group/token-plan');
    expect(modelId()).toBe('group/token-plan');
    process.env.SHIXI_MODEL = '  auto/deepseek-r1 ';
    expect(modelId()).toBe('auto/deepseek-r1');
  });
});
