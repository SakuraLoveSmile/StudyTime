// @vitest-environment node
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeDatabase, openDatabase, type Db } from './client';
import { getSettings, resetSettings, updateSettings } from './repo';
import { settings } from './schema';
import { DEFAULT_SETTINGS } from '@/lib/settings/schema';

let dir = '';
let db: Db;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'shixi-settings-'));
  db = openDatabase(join(dir, 'test.db'));
});

afterEach(() => {
  closeDatabase(db);
  rmSync(dir, { recursive: true, force: true });
});

describe('P1-04 settings singleton repo', () => {
  it('returns defaults without writing when no settings row exists', () => {
    expect(getSettings(db)).toEqual(DEFAULT_SETTINGS);
    expect(db.select().from(settings).all()).toEqual([]);
  });

  it('merges partial updates into id=1 and preserves other fields', () => {
    expect(updateSettings({ dailyNewLimit: 30 }, db)).toEqual({
      ok: true,
      settings: { ...DEFAULT_SETTINGS, dailyNewLimit: 30 },
    });
    expect(updateSettings({ modelId: '  auto/qwen4-max ' }, db)).toEqual({
      ok: true,
      settings: { ...DEFAULT_SETTINGS, dailyNewLimit: 30, modelId: 'auto/qwen4-max' },
    });
    const result = updateSettings({ theme: 'dark', fontScale: 1.15, maxIntervalDays: 120 }, db);
    expect(result).toEqual({
      ok: true,
      settings: {
        theme: 'dark',
        fontScale: 1.15,
        dailyNewLimit: 30,
        maxIntervalDays: 120,
        modelId: 'auto/qwen4-max',
      },
    });
    const rows = db.select().from(settings).all();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: 1, theme: 'dark', fontScale: 1.15, dailyNewLimit: 30, maxIntervalDays: 120, modelId: 'auto/qwen4-max' });
    expect(Number.isNaN(Date.parse(rows[0]!.updatedAt))).toBe(false);
    expect(getSettings(db)).toEqual(result.ok ? result.settings : DEFAULT_SETTINGS);
  });

  it('rejects invalid values without writing any row', () => {
    expect(updateSettings({ dailyNewLimit: 150 }, db)).toEqual({ ok: false, field: 'dailyNewLimit', reason: 'invalid' });
    expect(updateSettings({ dailyNewLimit: 20.5 }, db)).toEqual({ ok: false, field: 'dailyNewLimit', reason: 'invalid' });
    expect(updateSettings({ modelId: '   ' }, db)).toEqual({ ok: false, field: 'modelId', reason: 'invalid' });
    expect(db.select().from(settings).all()).toEqual([]);

    updateSettings({ dailyNewLimit: 30 }, db);
    const before = db.select().from(settings).all();
    expect(updateSettings({ modelId: '' }, db)).toEqual({ ok: false, field: 'modelId', reason: 'invalid' });
    expect(db.select().from(settings).all()).toEqual(before);
  });

  it('resets all five settings and clears the model override', () => {
    updateSettings({ theme: 'dark', fontScale: 1.25, dailyNewLimit: 80, maxIntervalDays: 60, modelId: 'auto/qwen4-max' }, db);
    expect(resetSettings(db)).toEqual(DEFAULT_SETTINGS);
    expect(getSettings(db)).toEqual(DEFAULT_SETTINGS);
    const rows = db.select().from(settings).all();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: 1, ...DEFAULT_SETTINGS });
  });
});
