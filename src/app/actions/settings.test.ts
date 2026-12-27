// @vitest-environment node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { revalidatePath } = vi.hoisted(() => ({ revalidatePath: vi.fn() }));
vi.mock('next/cache', () => ({ revalidatePath }));

import { t } from '@/copy/zh-CN';
import { closeDatabase, getDb } from '@/lib/db/client';
import { getSettings } from '@/lib/db/repo';
import { DEFAULT_SETTINGS } from '@/lib/settings/schema';
import { resetSettingsAction, saveSettingsAction } from './settings';

let dir = '';
const saved = {
  db: process.env.SHIXI_DB,
  model: process.env.SHIXI_MODEL,
  key: process.env.OPENAI_API_KEY,
  base: process.env.OPENAI_BASE_URL,
};

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shixi-settings-action-'));
  process.env.SHIXI_DB = path.join(dir, 'test.db');
  delete process.env.SHIXI_MODEL;
  revalidatePath.mockReset();
});

afterEach(() => {
  try { closeDatabase(getDb()); } catch { /* closed */ }
  for (const [key, value] of [
    ['SHIXI_DB', saved.db], ['SHIXI_MODEL', saved.model],
    ['OPENAI_API_KEY', saved.key], ['OPENAI_BASE_URL', saved.base],
  ] as const) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('P1-04 settings server actions', () => {
  it('saves a trimmed model override without touching the daily limit path', async () => {
    process.env.SHIXI_MODEL = 'auto/deepseek-r1';
    const result = await saveSettingsAction({ modelId: '  auto/qwen4-max ' });
    expect(result).toEqual({
      ok: true,
      settings: { ...DEFAULT_SETTINGS, modelId: 'auto/qwen4-max', effectiveModelId: 'auto/qwen4-max' },
    });
    expect(getSettings()).toMatchObject({ modelId: 'auto/qwen4-max' });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('revalidates the layout when dailyNewLimit changes and exposes only safe values', async () => {
    const secretKey = ['unit', 'test', 'key'].join('-');
    process.env.OPENAI_API_KEY = secretKey;
    process.env.OPENAI_BASE_URL = 'http://gateway.secret/v1';
    process.env.SHIXI_MODEL = 'auto/deepseek-r1';
    const result = await saveSettingsAction({ dailyNewLimit: 30 });
    expect(result).toEqual({
      ok: true,
      settings: { ...DEFAULT_SETTINGS, dailyNewLimit: 30, effectiveModelId: 'auto/deepseek-r1' },
    });
    expect(revalidatePath).toHaveBeenCalledTimes(1);
    expect(revalidatePath).toHaveBeenCalledWith('/', 'layout');
    const raw = JSON.stringify(result);
    expect(raw).not.toContain(secretKey);
    expect(raw).not.toContain('gateway.secret');
    expect(raw).not.toContain('OPENAI_');
  });

  it('returns field errors without writing or refreshing', async () => {
    await saveSettingsAction({ dailyNewLimit: 30 });
    revalidatePath.mockReset();
    const invalidDaily = await saveSettingsAction({ dailyNewLimit: 150 });
    expect(invalidDaily).toEqual({
      ok: false,
      field: 'dailyNewLimit',
      error: t('settings.dailyNew.error'),
      settings: { ...DEFAULT_SETTINGS, dailyNewLimit: 30, effectiveModelId: 'group/token-plan' },
    });
    const invalidModel = await saveSettingsAction({ modelId: '   ' });
    expect(invalidModel).toMatchObject({ ok: false, field: 'modelId', error: t('settings.model.error') });
    expect(getSettings()).toMatchObject({ dailyNewLimit: 30, modelId: null });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('resets all settings, refreshes the layout and falls back to the environment model', async () => {
    process.env.SHIXI_MODEL = 'auto/qwen4-max';
    await saveSettingsAction({
      theme: 'dark', fontScale: 1.15, dailyNewLimit: 80, maxIntervalDays: 60, modelId: 'gemini-2.5-pro',
    });
    revalidatePath.mockReset();
    const result = await resetSettingsAction();
    expect(result).toEqual({
      ok: true,
      settings: { ...DEFAULT_SETTINGS, effectiveModelId: 'auto/qwen4-max' },
    });
    expect(getSettings()).toEqual(DEFAULT_SETTINGS);
    expect(revalidatePath).toHaveBeenCalledWith('/', 'layout');
  });

  it('rejects stale sequenced writes so late saves cannot overwrite newer saves or a reset', async () => {
    const newer = await saveSettingsAction({ theme: 'dark' }, { seq: 200 });
    expect(newer.ok && newer.settings.theme).toBe('dark');
    const staleSave = await saveSettingsAction({ theme: 'light' }, { seq: 100 });
    expect(staleSave.ok && staleSave.settings.theme).toBe('dark');
    expect(getSettings().theme).toBe('dark');

    const reset = await resetSettingsAction({ seq: 300 });
    expect(reset.ok && reset.settings.theme).toBe('system');
    const staleAfterReset = await saveSettingsAction({ theme: 'light' }, { seq: 250 });
    expect(staleAfterReset.ok && staleAfterReset.settings.theme).toBe('system');
    expect(getSettings()).toEqual(DEFAULT_SETTINGS);

    const fresh = await saveSettingsAction({ theme: 'dark' }, { seq: 400 });
    expect(fresh.ok && fresh.settings.theme).toBe('dark');
    expect(getSettings().theme).toBe('dark');
  });

  it('R1-b keeps cross-field updates when requests arrive out of sequence', async () => {
    const daily = await saveSettingsAction({ dailyNewLimit: 30 }, { seq: 101 });
    expect(daily.ok && daily.settings.dailyNewLimit).toBe(30);
    const theme = await saveSettingsAction({ theme: 'dark' }, { seq: 100 });
    expect(theme.ok && theme.settings.theme).toBe('dark');
    expect(getSettings()).toMatchObject({ theme: 'dark', dailyNewLimit: 30 });

    const model = await saveSettingsAction({ modelId: 'auto/qwen4-max' }, { seq: 103 });
    expect(model.ok && model.settings.effectiveModelId).toBe('auto/qwen4-max');
    const scale = await saveSettingsAction({ fontScale: 1.25 }, { seq: 102 });
    expect(scale.ok && scale.settings.fontScale).toBe(1.25);
    expect(getSettings()).toMatchObject({
      theme: 'dark', dailyNewLimit: 30, modelId: 'auto/qwen4-max', fontScale: 1.25,
    });
  });

  it('R1-b rejects stale same-field writes while accepting newer same-field writes', async () => {
    await saveSettingsAction({ theme: 'dark' }, { seq: 120 });
    const stale = await saveSettingsAction({ theme: 'light' }, { seq: 110 });
    expect(stale.ok && stale.settings.theme).toBe('dark');
    expect(getSettings().theme).toBe('dark');
    const newer = await saveSettingsAction({ theme: 'light' }, { seq: 130 });
    expect(newer.ok && newer.settings.theme).toBe('light');
    expect(getSettings().theme).toBe('light');
    expect(stale.ok && stale.settings.theme).toBe('dark');
  });

  it('R1-b reset barrier rejects earlier saves but preserves later-arriving newer field writes', async () => {
    await saveSettingsAction({ theme: 'dark', dailyNewLimit: 30 }, { seq: 200 });
    const reset = await resetSettingsAction({ seq: 300 });
    expect(reset.ok && reset.settings).toMatchObject({ ...DEFAULT_SETTINGS, effectiveModelId: 'group/token-plan' });
    const stale = await saveSettingsAction({ theme: 'light' }, { seq: 250 });
    expect(stale.ok && stale.settings.theme).toBe('system');
    const equalToReset = await saveSettingsAction({ theme: 'light' }, { seq: 300 });
    expect(equalToReset.ok && equalToReset.settings.theme).toBe('system');
    expect(getSettings()).toEqual(DEFAULT_SETTINGS);

    const lateNewer = await saveSettingsAction({ theme: 'dark' }, { seq: 400 });
    expect(lateNewer.ok && lateNewer.settings.theme).toBe('dark');
    expect(getSettings()).toMatchObject({ ...DEFAULT_SETTINGS, theme: 'dark' });
    await resetSettingsAction({ seq: 450 });
    expect(getSettings()).toEqual(DEFAULT_SETTINGS);
  });

  it('R1-b keeps newer fields when a reset arrives after a later save', async () => {
    await saveSettingsAction({ theme: 'dark' }, { seq: 400 });
    const reset = await resetSettingsAction({ seq: 300 });
    expect(reset.ok && reset.settings.theme).toBe('dark');
    expect(getSettings()).toMatchObject({ ...DEFAULT_SETTINGS, theme: 'dark' });
  });

  it('R1-b handles missing or invalid sequence numbers without losing fields', async () => {
    await saveSettingsAction({ theme: 'dark' }, { seq: 101 });
    const legacy = await saveSettingsAction({ dailyNewLimit: 30 });
    expect(legacy.ok && legacy.settings).toMatchObject({ theme: 'dark', dailyNewLimit: 30 });
    const legacySameField = await saveSettingsAction({ theme: 'light' });
    expect(legacySameField.ok && legacySameField.settings.theme).toBe('dark');
    const invalidSameField = await saveSettingsAction({ theme: 'light' }, { seq: -1 });
    expect(invalidSameField.ok && invalidSameField.settings.theme).toBe('dark');
    const invalidSeq = await saveSettingsAction({ fontScale: 1.15 }, { seq: Number.NaN });
    expect(invalidSeq.ok && invalidSeq.settings).toMatchObject({
      theme: 'dark', dailyNewLimit: 30, fontScale: 1.15,
    });
    const staleAfterLegacy = await saveSettingsAction({ theme: 'light' }, { seq: 100 });
    expect(staleAfterLegacy.ok && staleAfterLegacy.settings.theme).toBe('dark');
    expect(getSettings()).toMatchObject({ theme: 'dark', dailyNewLimit: 30, fontScale: 1.15 });

    await resetSettingsAction();
    expect(getSettings()).toEqual(DEFAULT_SETTINGS);
    const staleAfterReset = await saveSettingsAction({ theme: 'light' }, { seq: 50 });
    expect(staleAfterReset.ok && staleAfterReset.settings.theme).toBe('system');
    expect(getSettings()).toEqual(DEFAULT_SETTINGS);

    await saveSettingsAction({ theme: 'dark' }, { seq: 300 });
    await resetSettingsAction({ seq: 400 });
    const legacyAfterSequencedReset = await saveSettingsAction({ theme: 'light' });
    expect(legacyAfterSequencedReset.ok && legacyAfterSequencedReset.settings.theme).toBe('system');
    expect(getSettings()).toEqual(DEFAULT_SETTINGS);
    const badSeqAfterReset = await saveSettingsAction({ theme: 'light' }, { seq: -1 });
    expect(badSeqAfterReset.ok && badSeqAfterReset.settings.theme).toBe('system');
    expect(getSettings()).toEqual(DEFAULT_SETTINGS);
  });

  it('R1-b keeps legacy unsequenced save working after a fresh unsequenced reset', async () => {
    await resetSettingsAction();
    const legacy = await saveSettingsAction({ theme: 'dark' });
    expect(legacy.ok && legacy.settings.theme).toBe('dark');
    expect(getSettings().theme).toBe('dark');
  });

  it('R1-b converges to the last user operation under arbitrary out-of-order delivery', async () => {
    // User order: theme dark 10 -> daily 30 20 -> reset 30; delivered reset, daily, theme.
    await resetSettingsAction({ seq: 30 });
    await saveSettingsAction({ dailyNewLimit: 30 }, { seq: 20 });
    await saveSettingsAction({ theme: 'dark' }, { seq: 10 });
    expect(getSettings()).toEqual(DEFAULT_SETTINGS);

    // User order: theme light 100 -> theme dark 120 -> daily 30 140; delivered daily, light, dark.
    await saveSettingsAction({ dailyNewLimit: 30 }, { seq: 140 });
    await saveSettingsAction({ theme: 'light' }, { seq: 100 });
    await saveSettingsAction({ theme: 'dark' }, { seq: 120 });
    expect(getSettings()).toMatchObject({ ...DEFAULT_SETTINGS, theme: 'dark', dailyNewLimit: 30 });
  });
});
