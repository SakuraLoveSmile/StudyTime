import type { FontScale, MaxIntervalDays, Theme } from '@/lib/settings/schema';
import type { SettingsView } from '../types';
import raw from './settings.json';

type RawState = (typeof raw.states)[keyof typeof raw.states] & { modelHintError?: string };

export const settingsStates = Object.keys(raw.states);

export function isSettingsState(state: string): state is keyof typeof raw.states {
  return Object.hasOwn(raw.states, state);
}

function optionsFor(value: string): string[] {
  if (value === 'models17') return [...raw.models17];
  if (value === 'presets') return [...raw.presets];
  throw new Error(`Unknown model options: ${value}`);
}

export function settingsFixture(state: string, scaleOverride?: number): SettingsView {
  if (!isSettingsState(state)) throw new Error(`Unknown frame state: ${state}`);
  const value = raw.states[state] as RawState;
  const today = { ...raw.today };
  const remaining = Math.min(today.eligibleNew, Math.max(0, value.dailyNewLimit - today.learnedNewToday));
  today.due = today.reviewDue + remaining;
  return {
    theme: value.theme as Theme,
    fontScale: (scaleOverride ?? value.fontScale) as FontScale,
    dailyNewLimit: value.dailyNewLimit,
    dailyNewDraft: value.dailyNewDraft,
    dailyNewError: value.dailyNewError,
    maxIntervalDays: value.maxIntervalDays as MaxIntervalDays,
    modelId: value.modelId,
    modelDraft: value.modelDraft,
    modelFetch: value.modelFetch as SettingsView['modelFetch'],
    modelOptions: optionsFor(value.modelOptions),
    modelHintKind: value.modelHintKind as SettingsView['modelHintKind'],
    modelHintError: value.modelHintError ?? '',
    status: value.status,
    statusText: value.statusText,
    feedbackText: value.feedbackText,
    today,
    presets: [...raw.presets],
    models: [...raw.models17],
  };
}
