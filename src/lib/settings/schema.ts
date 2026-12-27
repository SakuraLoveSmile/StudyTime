export const THEMES = ['system', 'light', 'dark'] as const;
export type Theme = (typeof THEMES)[number];

export const FONT_SCALES = [1, 1.15, 1.25] as const;
export type FontScale = (typeof FONT_SCALES)[number];

export const MAX_INTERVAL_DAYS_OPTIONS = [60, 120, 240, 365] as const;
export type MaxIntervalDays = (typeof MAX_INTERVAL_DAYS_OPTIONS)[number];

export const DAILY_NEW_LIMIT_MIN = 5;
export const DAILY_NEW_LIMIT_MAX = 100;

export const DEFAULT_THEME: Theme = 'system';
export const DEFAULT_FONT_SCALE: FontScale = 1;
export const DEFAULT_DAILY_NEW_LIMIT = 20;
export const DEFAULT_MAX_INTERVAL_DAYS: MaxIntervalDays = 365;
export const DEFAULT_MODEL = 'group/token-plan';
export const DEFAULT_MODEL_ID = DEFAULT_MODEL;
export const MODEL_PRESETS = [DEFAULT_MODEL, 'auto/qwen4-max'] as const;

export const TIER_BY_MAX_INTERVAL: Record<MaxIntervalDays, number> = {
  60: 6,
  120: 7,
  240: 8,
  365: 9,
};

export interface SettingsValues {
  theme: Theme;
  fontScale: FontScale;
  dailyNewLimit: number;
  maxIntervalDays: MaxIntervalDays;
  modelId: string | null;
}

export interface EffectiveSettings extends SettingsValues {
  effectiveModelId: string;
}

export const DEFAULT_SETTINGS: SettingsValues = {
  theme: DEFAULT_THEME,
  fontScale: DEFAULT_FONT_SCALE,
  dailyNewLimit: DEFAULT_DAILY_NEW_LIMIT,
  maxIntervalDays: DEFAULT_MAX_INTERVAL_DAYS,
  modelId: null,
};

export type SettingsField = keyof SettingsValues;
export type SettingsPatch = Partial<SettingsValues>;
export type SettingsPatchInput = Partial<Record<SettingsField, unknown>>;

export type SettingsPatchResult =
  | { ok: true; patch: SettingsPatch }
  | { ok: false; field: SettingsField; reason: 'invalid' };

export function parseTheme(value: unknown): Theme | null {
  return typeof value === 'string' && (THEMES as readonly string[]).includes(value)
    ? value as Theme
    : null;
}

export function parseFontScale(value: unknown): FontScale | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  const number = typeof value === 'number' ? value : Number(value.trim());
  if (!Number.isFinite(number)) return null;
  return (FONT_SCALES as readonly number[]).includes(number) ? number as FontScale : null;
}

export function parseMaxIntervalDays(value: unknown): MaxIntervalDays | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  if (typeof value === 'string' && !/^\d+$/.test(value.trim())) return null;
  const number = typeof value === 'number' ? value : Number(value.trim());
  if (!Number.isInteger(number)) return null;
  return (MAX_INTERVAL_DAYS_OPTIONS as readonly number[]).includes(number)
    ? number as MaxIntervalDays
    : null;
}

export function parseDailyNewLimit(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isInteger(value) && value >= DAILY_NEW_LIMIT_MIN && value <= DAILY_NEW_LIMIT_MAX
      ? value
      : null;
  }
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const number = Number(trimmed);
  if (!Number.isSafeInteger(number) || number < DAILY_NEW_LIMIT_MIN || number > DAILY_NEW_LIMIT_MAX) return null;
  return number;
}

export function parseModelId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function tierForMaxInterval(days: MaxIntervalDays): number {
  return TIER_BY_MAX_INTERVAL[days];
}

export function parseSettingsPatch(input: unknown): SettingsPatchResult {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return { ok: false, field: 'theme', reason: 'invalid' };
  }
  const record = input as Record<string, unknown>;
  const patch: SettingsPatch = {};

  if (record.theme !== undefined) {
    const theme = parseTheme(record.theme);
    if (theme === null) return { ok: false, field: 'theme', reason: 'invalid' };
    patch.theme = theme;
  }
  if (record.fontScale !== undefined) {
    const fontScale = parseFontScale(record.fontScale);
    if (fontScale === null) return { ok: false, field: 'fontScale', reason: 'invalid' };
    patch.fontScale = fontScale;
  }
  if (record.dailyNewLimit !== undefined) {
    const dailyNewLimit = parseDailyNewLimit(record.dailyNewLimit);
    if (dailyNewLimit === null) return { ok: false, field: 'dailyNewLimit', reason: 'invalid' };
    patch.dailyNewLimit = dailyNewLimit;
  }
  if (record.maxIntervalDays !== undefined) {
    const maxIntervalDays = parseMaxIntervalDays(record.maxIntervalDays);
    if (maxIntervalDays === null) return { ok: false, field: 'maxIntervalDays', reason: 'invalid' };
    patch.maxIntervalDays = maxIntervalDays;
  }
  if (record.modelId !== undefined) {
    const modelId = parseModelId(record.modelId);
    if (modelId === null) return { ok: false, field: 'modelId', reason: 'invalid' };
    patch.modelId = modelId;
  }
  return { ok: true, patch };
}
