'use server';

import { revalidatePath } from 'next/cache';
import { t } from '@/copy/zh-CN';
import { databasePath, getDb } from '@/lib/db/client';
import { getSettings, replaceSettings, updateSettings } from '@/lib/db/repo';
import { resolveModelId } from '@/lib/distill/model';
import {
  DEFAULT_SETTINGS,
  parseSettingsPatch,
  type EffectiveSettings,
  type SettingsField,
  type SettingsPatchInput,
  type SettingsValues,
} from '@/lib/settings/schema';

export type SettingsActionResult =
  | { ok: true; settings: EffectiveSettings }
  | { ok: false; field: SettingsField; error: string; settings: EffectiveSettings };

export type SettingsResetResult = { ok: true; settings: EffectiveSettings };
export type SettingsWriteOptions = { seq?: number };

const FIELD_KEYS: readonly SettingsField[] = [
  'theme', 'fontScale', 'dailyNewLimit', 'maxIntervalDays', 'modelId',
];

interface WriteState {
  fieldSeq: Record<SettingsField, number>;
  resetSeq: number;
  maxSeq: number;
}

/** Per-database write ordering: per-field sequence plus a global reset barrier. */
const writeStates = new Map<string, WriteState>();

function writeState(key: string): WriteState {
  let state = writeStates.get(key);
  if (!state) {
    state = {
      fieldSeq: { theme: 0, fontScale: 0, dailyNewLimit: 0, maxIntervalDays: 0, modelId: 0 },
      resetSeq: -1,
      maxSeq: 0,
    };
    writeStates.set(key, state);
  }
  return state;
}

function validSeq(seq: unknown): number | undefined {
  return typeof seq === 'number' && Number.isFinite(seq) && seq >= 0 ? seq : undefined;
}

function effective(values: SettingsValues): EffectiveSettings {
  return { ...values, effectiveModelId: resolveModelId(values.modelId) };
}

function fieldError(field: SettingsField): string {
  if (field === 'dailyNewLimit') return t('settings.dailyNew.error');
  if (field === 'modelId') return t('settings.model.error');
  return 'invalid setting';
}

function refreshLayout(): void {
  try {
    revalidatePath('/', 'layout');
  } catch {
    // Unit tests call actions outside a Next request; production always has a request store.
  }
}

/** P1-04: validate and merge one settings patch; invalid values never reach the database. */
export async function saveSettingsAction(
  patch: SettingsPatchInput,
  options: SettingsWriteOptions = {},
): Promise<SettingsActionResult> {
  const db = getDb();
  const key = databasePath();
  const state = writeState(key);
  const before = getSettings(db);
  const parsed = parseSettingsPatch(patch);
  if (!parsed.ok) {
    return { ok: false, field: parsed.field, error: fieldError(parsed.field), settings: effective(before) };
  }
  const explicitSeq = validSeq(options.seq);
  // Unsequenced/legacy calls use the lowest sequence: they never overwrite an already
  // sequenced field or bypass a reset barrier, but still merge into untouched fields.
  const seq = explicitSeq ?? 0;
  if (seq <= state.resetSeq) {
    return { ok: true, settings: effective(before) };
  }
  const filtered: Partial<SettingsValues> = {};
  for (const field of FIELD_KEYS) {
    const value = parsed.patch[field];
    if (value === undefined) continue;
    if (seq < state.fieldSeq[field]) continue;
    (filtered as Record<SettingsField, unknown>)[field] = value;
  }
  const fields = FIELD_KEYS.filter(field => filtered[field] !== undefined);
  if (fields.length === 0) {
    return { ok: true, settings: effective(before) };
  }
  const result = updateSettings(filtered, db);
  if (!result.ok) {
    return { ok: false, field: result.field, error: fieldError(result.field), settings: effective(before) };
  }
  for (const field of fields) {
    state.fieldSeq[field] = Math.max(state.fieldSeq[field], seq);
  }
  state.maxSeq = Math.max(state.maxSeq, seq);
  if (result.settings.dailyNewLimit !== before.dailyNewLimit) refreshLayout();
  return { ok: true, settings: effective(result.settings) };
}

/** P1-04: restore all five settings to defaults and refresh the layout due count. */
export async function resetSettingsAction(options: SettingsWriteOptions = {}): Promise<SettingsResetResult> {
  const db = getDb();
  const key = databasePath();
  const state = writeState(key);
  const current = getSettings(db);
  const explicitSeq = validSeq(options.seq);
  const seq = explicitSeq ?? state.maxSeq;
  if (explicitSeq !== undefined && seq <= state.resetSeq) {
    return { ok: true, settings: effective(current) };
  }
  const next: SettingsValues = { ...current };
  for (const field of FIELD_KEYS) {
    if (state.fieldSeq[field] <= seq) {
      (next as unknown as Record<SettingsField, unknown>)[field] = DEFAULT_SETTINGS[field];
      state.fieldSeq[field] = seq;
    }
  }
  if (seq > 0 || explicitSeq !== undefined) state.resetSeq = Math.max(state.resetSeq, seq);
  state.maxSeq = Math.max(state.maxSeq, seq);
  const values = replaceSettings(next, db);
  refreshLayout();
  return { ok: true, settings: effective(values) };
}
