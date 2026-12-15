import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MODEL,
  DEFAULT_SETTINGS,
  parseDailyNewLimit,
  parseFontScale,
  parseMaxIntervalDays,
  parseModelId,
  parseSettingsPatch,
  parseTheme,
  tierForMaxInterval,
} from './schema';

describe('P1-04 settings schema', () => {
  it('defines the agreed defaults and interval tier map', () => {
    expect(DEFAULT_SETTINGS).toEqual({
      theme: 'system',
      fontScale: 1,
      dailyNewLimit: 20,
      maxIntervalDays: 365,
      modelId: null,
    });
    expect(DEFAULT_MODEL).toBe('group/token-plan');
    expect([60, 120, 240, 365].map((days) => tierForMaxInterval(days as 60 | 120 | 240 | 365)))
      .toEqual([6, 7, 8, 9]);
  });

  it('accepts only the inclusive 5–100 integer daily new limit', () => {
    for (const value of [5, 100, 20, '5', '100', ' 42 ']) {
      expect(parseDailyNewLimit(value)).toBe(Number(value));
    }
    for (const value of [4, 101, 0, -1, 20.5, '20.5', '', '   ', 'abc', '5px', '+5', null, undefined, true, NaN, Infinity]) {
      expect(parseDailyNewLimit(value)).toBeNull();
    }
  });

  it('trims model IDs and rejects blank values', () => {
    expect(parseModelId('  auto/qwen4-max  ')).toBe('auto/qwen4-max');
    expect(parseModelId('group/token-plan')).toBe('group/token-plan');
    for (const value of ['', '   ', '\t\n', null, undefined, 123]) {
      expect(parseModelId(value)).toBeNull();
    }
  });

  it('validates enums for theme, font scale and max interval', () => {
    expect(['system', 'light', 'dark'].map(parseTheme)).toEqual(['system', 'light', 'dark']);
    expect(parseTheme('auto')).toBeNull();
    expect([1, 1.15, 1.25, '1.15'].map(parseFontScale)).toEqual([1, 1.15, 1.25, 1.15]);
    expect(parseFontScale(1.2)).toBeNull();
    expect(parseFontScale('')).toBeNull();
    expect([60, 120, 240, 365, '240'].map(parseMaxIntervalDays)).toEqual([60, 120, 240, 365, 240]);
    expect(parseMaxIntervalDays(30)).toBeNull();
    expect(parseMaxIntervalDays('120.0')).toBeNull();
  });

  it('parses partial patches and reports the failing field', () => {
    expect(parseSettingsPatch({ dailyNewLimit: '30' })).toEqual({ ok: true, patch: { dailyNewLimit: 30 } });
    expect(parseSettingsPatch({ modelId: '  auto/qwen4-max ' })).toEqual({ ok: true, patch: { modelId: 'auto/qwen4-max' } });
    expect(parseSettingsPatch({ theme: 'dark', fontScale: 1.15, maxIntervalDays: 120 })).toEqual({
      ok: true,
      patch: { theme: 'dark', fontScale: 1.15, maxIntervalDays: 120 },
    });
    expect(parseSettingsPatch({ unknown: 'ignored' })).toEqual({ ok: true, patch: {} });
    expect(parseSettingsPatch({ dailyNewLimit: 150 })).toEqual({ ok: false, field: 'dailyNewLimit', reason: 'invalid' });
    expect(parseSettingsPatch({ modelId: '   ' })).toEqual({ ok: false, field: 'modelId', reason: 'invalid' });
    expect(parseSettingsPatch({ dailyNewLimit: 30, modelId: '' })).toEqual({ ok: false, field: 'modelId', reason: 'invalid' });
    expect(parseSettingsPatch({ theme: 'auto' })).toEqual({ ok: false, field: 'theme', reason: 'invalid' });
    expect(parseSettingsPatch({ fontScale: 2 })).toEqual({ ok: false, field: 'fontScale', reason: 'invalid' });
    expect(parseSettingsPatch({ maxIntervalDays: 30 })).toEqual({ ok: false, field: 'maxIntervalDays', reason: 'invalid' });
  });
});
